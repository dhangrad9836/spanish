// Speech: Castilian Spanish text-to-speech and microphone recognition with scoring.

import { getSettings } from './store.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
let voices = [];
let voicesReady = false;
const voiceListeners = new Set();

function refreshVoices() {
  if (!synth) return;
  const all = synth.getVoices() || [];
  if (!all.length) return;
  voices = all;
  voicesReady = true;
  voiceListeners.forEach((fn) => {
    try { fn(voices); } catch { /* listener removed itself */ }
  });
}

export function initVoices(cb) {
  if (!synth) {
    cb([]);
    return () => {};
  }
  if (voicesReady) {
    cb(voices);
    return () => {};
  }
  refreshVoices();
  if (voicesReady) {
    cb(voices);
    return () => {};
  }
  const listener = (list) => {
    const esVoices = list.filter((v) => /^es/i.test(v.lang));
    if (esVoices.length) {
      cb(esVoices);
      voiceListeners.delete(listener);
    }
  };
  voiceListeners.add(listener);
  synth.addEventListener?.('voiceschanged', refreshVoices);
  // Fallback poll: some browsers populate the list late and never fire the event.
  let tries = 0;
  const t = setInterval(() => {
    tries += 1;
    refreshVoices();
    const es = voices.filter((v) => /^es/i.test(v.lang));
    if (es.length || tries > 40) {
      clearInterval(t);
      cb(es);
    }
  }, 250);
  return () => {
    clearInterval(t);
    voiceListeners.delete(listener);
  };
}

const rank = (v) => {
  let score = 0;
  if (v.lang.replace('_', '-').toLowerCase() === 'es-es') score += 100;
  if (/spain|españa|español/i.test(v.name)) score += 40;
  if (/mónica|monica|paulina|helena|laura|elena|carmen|jorge|diego|pablo/i.test(v.name)) score += 12;
  if (/^es/i.test(v.lang)) score += 10;
  if (v.localService) score += 3;
  return score;
};

export function spanishVoices() {
  return voices.filter((v) => /^es/i.test(v.lang)).sort((a, b) => rank(b) - rank(a));
}

export function pickVoice() {
  const { voiceURI } = getSettings();
  if (voiceURI) {
    const chosen = voices.find((v) => v.voiceURI === voiceURI);
    if (chosen) return chosen;
  }
  return spanishVoices()[0] || null;
}

export function ttsSupported() {
  return Boolean(synth) && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function hasSpanishVoice() {
  return spanishVoices().length > 0;
}

/** Speak Spanish text. Returns false when the browser cannot synthesise speech. */
export function speak(text, { rate, onEnd } = {}) {
  if (!ttsSupported()) return false;
  try {
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'es-ES';
    const voice = pickVoice();
    if (voice) utter.voice = voice;
    const settings = getSettings();
    utter.rate = rate ?? settings.rate;
    utter.pitch = 1;
    if (onEnd) utter.onend = onEnd;
    synth.speak(utter);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking() {
  try { synth?.cancel(); } catch { /* noop */ }
}

/* ------------------------- microphone recognition ------------------------- */

const SR = typeof window !== 'undefined'
  ? window.SpeechRecognition || window.webkitSpeechRecognition
  : null;

export const sttSupported = Boolean(SR);
export const sttBrowserHint = 'Microphone scoring works in Chrome and Edge (desktop or Android).';

/** Listen once in Spanish. Resolves { alternatives: string[] }. */
export function listenOnce({ timeoutMs = 9000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!SR) {
      reject(new Error('unsupported'));
      return;
    }
    let rec;
    try {
      rec = new SR();
    } catch {
      reject(new Error('unsupported'));
      return;
    }
    rec.lang = 'es-ES';
    rec.interimResults = false;
    rec.continuous = false;
    rec.maxAlternatives = 3;

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      try { rec.stop(); } catch { /* already stopped */ }
      resolve(value);
    };

    rec.onresult = (event) => {
      const result = event.results && event.results[0];
      const alternatives = result ? [...result].map((alt) => alt.transcript || '').filter(Boolean) : [];
      finish({ alternatives });
    };
    rec.onerror = (event) => {
      if (settled) return;
      settled = true;
      reject(new Error(event.error || 'speech-error'));
    };
    rec.onend = () => finish({ alternatives: [] });

    try {
      rec.start();
    } catch {
      settled = true;
      reject(new Error('start-failed'));
      return;
    }
    setTimeout(() => finish({ alternatives: [] }), timeoutMs);
  });
}

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zñ\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function words(text) {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

/** Longest-common-subsequence alignment: which target words were actually said. */
function align(target, heard) {
  const rows = target.length + 1;
  const cols = heard.length + 1;
  const dp = Array.from({ length: rows }, () => new Array(cols).fill(0));
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      dp[i][j] = target[i - 1] === heard[j - 1]
        ? dp[i - 1][j - 1] + 1
        : Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  const marks = new Array(target.length).fill(false);
  let i = target.length;
  let j = heard.length;
  while (i > 0 && j > 0) {
    if (target[i - 1] === heard[j - 1]) {
      marks[i - 1] = true;
      i -= 1;
      j -= 1;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i -= 1;
    } else {
      j -= 1;
    }
  }
  return { marks, matched: marks.filter(Boolean).length };
}

/**
 * Compare what the learner said with the target phrase.
 * Returns { score, marks, heard, words, hits }.
 */
export function scoreAttempt(target, alternatives = []) {
  const targetWords = words(target);
  let best = {
    score: 0,
    marks: targetWords.map(() => false),
    heard: '',
    hits: 0,
  };
  for (const alt of alternatives) {
    if (!alt) continue;
    const heardWords = words(alt);
    if (!heardWords.length) continue;
    const { marks, matched } = align(targetWords, heardWords);
    const score = targetWords.length ? Math.round((matched / targetWords.length) * 100) : 0;
    if (score > best.score || (score === best.score && alt.length > best.heard.length)) {
      best = { score, marks, heard: alt, hits: matched };
    }
  }
  return { ...best, wordsTarget: targetWords, wordsHeard: words(best.heard) };
}

export function scoreBand(score) {
  if (score >= 85) return { tone: 'ok', label: '¡Muy bien!', message: 'That sounds like the real thing. Say it once more without reading.' };
  if (score >= 60) return { tone: 'mid', label: 'Casi', message: 'Close — the words are there. Check the highlighted ones and try again.' };
  return { tone: 'bad', label: 'Otra vez', message: 'Say it slowly, word by word, then at normal speed.' };
}
