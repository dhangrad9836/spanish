// Fluidez — app shell, router and views.

import {
  SCENARIOS, SCENARIO_BY_ID, ALL_PHRASES, PHRASES_BY_SCENARIO,
  VERBS, PERSONS, TENSE_LABELS, TENSE_HINTS,
  PRONUNCIATION, GRAMMAR, SPAIN_VOCAB, FAMILY_VOCAB,
} from './data.js';
import * as store from './store.js';
import {
  speak, stopSpeaking, initVoices, spanishVoices, ttsSupported,
  sttSupported, sttBrowserHint, listenOnce, scoreAttempt, scoreBand,
} from './speech.js';
import { esc, shuffle, sample, pick, toast, greetingEs, dateEs, ICONS, $$, plural } from './ui.js';

const app = document.getElementById('app');
const nav = document.getElementById('nav');
const headerStats = document.getElementById('header-stats');

/* ------------------------------ sessions ------------------------------ */
let reviewSession = null;
let listenSession = null;
let speakSession = null;
let speakScenarioId = 'familia';
let selectedVerb = 'ser';
let verbQuestion = null;
let currentRoute = '';

/* ------------------------------- helpers ------------------------------ */

function scenarioStrength(scenario) {
  const phrases = PHRASES_BY_SCENARIO[scenario.id];
  if (!phrases.length) return 0;
  const total = phrases.reduce((sum, p) => sum + store.cardStrength(p.id), 0);
  return Math.round((total / phrases.length) * 100);
}

function scenarioLearned(scenario) {
  return PHRASES_BY_SCENARIO[scenario.id].filter((p) => {
    const c = store.getCard(p.id);
    return c && c.box >= 4;
  }).length;
}

function scenarioCard(scenario) {
  const pct = scenarioStrength(scenario);
  const learned = scenarioLearned(scenario);
  return `
    <a class="scenario" href="#/escenario/${esc(scenario.id)}">
      <div class="scenario-top">
        <span class="emoji" aria-hidden="true">${scenario.emoji}</span>
        <span class="chip">${esc(scenario.level)}</span>
      </div>
      <h3>${esc(scenario.title)}</h3>
      <div class="es-name">${esc(scenario.es)}</div>
      <p>${esc(scenario.blurb)}</p>
      <div class="meter">
        <div class="meter-label"><span>${learned}/${scenario.phrases.length} solid</span><span>${pct}%</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </div>
    </a>`;
}

function phraseRow(phrase, { mic = true } = {}) {
  return `
    <article class="phrase">
      <div>
        <div class="es" lang="es">${esc(phrase.es)}</div>
        <div class="en">${esc(phrase.en)}</div>
        ${phrase.note ? `<div class="note">${esc(phrase.note)}</div>` : ''}
      </div>
      <div class="actions">
        <button class="btn btn-icon btn-ghost" data-say="${esc(phrase.es)}" aria-label="Play audio: ${esc(phrase.es)}" title="Play">${ICONS.play}</button>
        <button class="btn btn-icon btn-ghost" data-slow="${esc(phrase.es)}" aria-label="Play slowly: ${esc(phrase.es)}" title="Play slowly">${ICONS.slow}</button>
        ${mic ? `<button class="btn btn-icon btn-ghost" data-check="${esc(phrase.id)}" aria-label="Say it into the microphone: ${esc(phrase.es)}" title="Say it">${ICONS.mic}</button>` : ''}
      </div>
      <div class="result" data-result="${esc(phrase.id)}" aria-live="polite"></div>
    </article>`;
}

function pageHead(title, sub, { back = null } = {}) {
  return `
    <div class="section-head" style="margin-top:1.5rem">
      <div>
        ${back ? `<a href="${esc(back.href)}" style="font-size:.8rem;font-weight:650;text-decoration:none">← ${esc(back.label)}</a>` : ''}
        <h1 style="font-size:clamp(1.6rem,3.4vw,2.1rem);margin-top:.3rem">${esc(title)}</h1>
        ${sub ? `<p class="muted" style="max-width:62ch;margin:0">${esc(sub)}</p>` : ''}
      </div>
    </div>`;
}

function displayTokens(phrase) {
  return phrase.trim().split(/\s+/)
    .map((t) => t.replace(/[¿?¡!.,;:"'«»()]/g, ''))
    .filter(Boolean);
}

function marksHTML(phrase, result) {
  const display = displayTokens(phrase);
  const words = display.length === result.wordsTarget.length ? display : result.wordsTarget;
  return words.map((w, i) => {
    const hit = result.marks[i];
    return `<span class="chip ${hit ? 'teal' : ''}" style="${hit ? '' : 'border-color:#ecc3bf;color:#8d2a22;background:#fdf7f6'}">${esc(w)}</span>`;
  }).join(' ');
}

async function checkPhrase(id, button, resultEl) {
  if (!sttSupported) {
    resultEl.className = 'result bad';
    resultEl.textContent = sttBrowserHint;
    return;
  }
  if (button.classList.contains('listening')) return;
  const phrase = ALL_PHRASES.find((p) => p.id === id);
  if (!phrase) return;

  button.classList.add('listening');
  resultEl.className = 'result';
  resultEl.textContent = 'Listening… say it now.';
  try {
    const { alternatives } = await listenOnce();
    if (!alternatives.length) {
      resultEl.className = 'result mid';
      resultEl.textContent = 'I didn’t catch that. Tap the mic and speak straight away.';
      return;
    }
    const result = scoreAttempt(phrase.es, alternatives);
    const band = scoreBand(result.score);
    resultEl.className = `result ${band.tone}`;
    resultEl.innerHTML = `${result.score}% · ${esc(band.label)} — heard “${esc(result.heard)}”
      <div class="chip-row" style="margin-top:.4rem">${marksHTML(phrase.es, result)}</div>`;
    store.awardXp(result.score >= 85 ? 6 : result.score >= 60 ? 3 : 1);
    renderHeader();
  } catch (error) {
    const msg = error.message === 'not-allowed' || error.message === 'service-not-allowed'
      ? 'Microphone blocked. Allow microphone access for this site, then try again.'
      : error.message === 'no-speech'
        ? 'I didn’t hear anything. Tap and speak straight away.'
        : error.message === 'unsupported'
          ? sttBrowserHint
          : 'Something interrupted the microphone. Try again.';
    resultEl.className = 'result bad';
    resultEl.textContent = msg;
  } finally {
    button.classList.remove('listening');
  }
}

/* ------------------------------- header ------------------------------- */

function renderHeader() {
  const state = store.getState();
  const lvl = store.level();
  headerStats.innerHTML = `
    <span class="chip gold" title="Daily streak">🔥 ${state.streak}</span>
    <span class="chip accent" title="Cards due today">${store.dueIds().length} due</span>
    <span class="chip" title="Level">${esc(lvl.label)}</span>`;
}

function setActive(name) {
  const map = { escenario: 'escenarios', ajustes: '' };
  const target = map[name] !== undefined ? map[name] : name;
  $$('#nav a', nav).forEach((a) => {
    a.classList.toggle('active', a.dataset.route === (target || 'home'));
  });
}

/* -------------------------------- home -------------------------------- */

function dayOfYear() {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now - start) / 86400000);
}

function renderHome() {
  const state = store.getState();
  const due = store.dueIds().length;
  const seen = store.seenCount();
  const total = ALL_PHRASES.length;
  const lvl = store.level();
  const phraseOfDay = ALL_PHRASES[dayOfYear() % ALL_PHRASES.length];
  const last = state.lastScenario && SCENARIO_BY_ID[state.lastScenario];
  const suggestions = [...SCENARIOS]
    .map((s) => ({ s, pct: scenarioStrength(s) }))
    .filter((x) => x.pct < 70)
    .slice(0, 6);
  const suggested = suggestions[0]?.s || SCENARIOS[0];
  const learnedPct = total ? Math.round((seen / total) * 100) : 0;

  app.innerHTML = `
    <section class="hero">
      <p class="eyebrow">${esc(dateEs())} · ${esc(greetingEs())}</p>
      <h1>Speak Spanish with the people around you.</h1>
      <p class="lede">Castilian Spanish for the dinner table, the phone call to your <em>suegra</em>, and the queue at the <em>ayuntamiento</em> — with audio, spaced review and microphone feedback.</p>
      <div class="btn-row">
        <a class="btn btn-primary" href="#/repaso">${due ? `Review ${plural(due, 'card', 'cards')}` : 'Start reviewing'} ${ICONS.arrow}</a>
        <a class="btn" href="#/hablar">Practise speaking</a>
        <a class="btn btn-ghost" href="#/escenarios">Browse 18 scenarios</a>
      </div>
    </section>

    <div class="stats">
      <div class="stat accent"><b>${state.streak}</b><span>Day streak</span></div>
      <div class="stat teal"><b>${due}</b><span>Due today</span></div>
      <div class="stat"><b>${lvl.label}</b><span>${esc(lvl.name)}</span></div>
      <div class="stat"><b>${seen}<small class="muted">/${total}</small></b><span>Phrases started</span></div>
    </div>

    <section class="section">
      <div class="section-head"><h2>Your practice</h2></div>
      <div class="grid narrow">
        <a class="card tinted" href="#/repaso" style="text-decoration:none;color:inherit">
          <h3>Repaso · Review</h3>
          <p class="muted" style="font-size:.85rem">Spaced repetition that brings a phrase back right before you’d forget it${due ? ` — ${plural(due, 'card is', 'cards are')} waiting.` : '.'}</p>
          <div class="bar teal" style="margin-top:.5rem"><i style="width:${Math.min(100, learnedPct)}%"></i></div>
        </a>
        <a class="card tinted" href="#/escuchar" style="text-decoration:none;color:inherit">
          <h3>Escuchar · Listen</h3>
          <p class="muted" style="font-size:.85rem">Hear a phrase at natural speed and pick the meaning. This is the skill that makes real conversations possible.</p>
        </a>
        <a class="card tinted" href="#/hablar" style="text-decoration:none;color:inherit">
          <h3>Hablar · Speak</h3>
          <p class="muted" style="font-size:.85rem">Say the line into your microphone and get a word-by-word score against the Spanish a native speaker would use.</p>
        </a>
        <a class="card tinted" href="#/verbos" style="text-decoration:none;color:inherit">
          <h3>Verbos · Verbs</h3>
          <p class="muted" style="font-size:.85rem">The 16 verbs that carry most conversations, conjugated for Spain, with a quick drill.</p>
        </a>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Frase del día</h2><span class="chip">${esc(phraseOfDay.scenarioTitle)}</span></div>
      <div class="card" style="display:grid;gap:.5rem">
        <div class="word-of-day">
          <div class="es" lang="es">${esc(phraseOfDay.es)}</div>
          <div class="en">${esc(phraseOfDay.en)}</div>
        </div>
        ${phraseOfDay.note ? `<div class="note" style="font-size:.8rem;color:#7a5b16;background:#fdf6e6;border-left:3px solid #e9bc55;padding:.4rem .55rem;border-radius:0 8px 8px 0">${esc(phraseOfDay.note)}</div>` : ''}
        <div class="btn-row">
          <button class="btn btn-sm" data-say="${esc(phraseOfDay.es)}">${ICONS.play} Play</button>
          <button class="btn btn-sm" data-slow="${esc(phraseOfDay.es)}">${ICONS.slow} Slow</button>
          <a class="btn btn-sm btn-ghost" href="#/escenario/${esc(phraseOfDay.scenarioId)}">Open scenario ${ICONS.arrow}</a>
        </div>
      </div>
    </section>

    ${last ? `
    <section class="section">
      <div class="section-head"><h2>Pick up where you left off</h2><a href="#/escenarios">All scenarios →</a></div>
      <a class="scenario" href="#/escenario/${esc(last.id)}">
        <div class="scenario-top"><span class="emoji">${last.emoji}</span><span class="chip">${esc(last.level)}</span></div>
        <h3>${esc(last.title)}</h3>
        <div class="es-name">${esc(last.es)}</div>
        <div class="bar"><i style="width:${scenarioStrength(last)}%"></i></div>
      </a>
    </section>` : ''}

    <section class="section">
      <div class="section-head">
        <h2>Suggested next: <span class="muted" style="font-weight:400">${esc(suggested.title)}</span></h2>
        <a href="#/escenarios">All 18 →</a>
      </div>
      <div class="grid">${suggestions.map((item) => scenarioCard(item.s)).join('')}</div>
    </section>

    <section class="section">
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))">
        <div class="card">
          <h3>A 30-minute routine that works</h3>
          <div class="plan" style="margin-top:.6rem">
            <div class="plan-item"><b>10′</b><span>Review the cards that are due. Say every Spanish line out loud, even quietly.</span></div>
            <div class="plan-item"><b>5′</b><span>Listen mode: ten phrases at natural speed, no reading.</span></div>
            <div class="plan-item"><b>10′</b><span>Speak mode on one scenario you’ll actually live this week.</span></div>
            <div class="plan-item"><b>5′</b><span>Read one guide section, then use it once in conversation.</span></div>
          </div>
        </div>
        <div class="card">
          <h3>How to get fluent, not just good at cards</h3>
          <ul class="check-list">
            <li>Say the Spanish out loud every time — reading silently builds recognition, not speech.</li>
            <li>Use “no lo he entendido” in real life. Every time you do, the next conversation gets easier.</li>
            <li>Ask your wife’s family to correct one thing per meal. More than that is overwhelming.</li>
            <li>Pick one scenario before each family event and rehearse it until it’s automatic.</li>
          </ul>
        </div>
      </div>
    </section>

    <p class="muted" style="font-size:.8rem;margin-top:1.4rem">
      ${ttsSupported() ? 'Audio uses the Spanish voice installed on this device — you can choose it in Settings.' : 'This browser cannot speak text. Try Chrome or Edge.'}
      · <a href="#/ajustes">Settings</a>
    </p>`;
}

/* ------------------------------ scenarios ----------------------------- */

function renderScenarios() {
  const levels = ['A1', 'A2', 'B1'];
  app.innerHTML = `
    ${pageHead('Scenarios', 'Everything you actually need to do in Spanish. Open one, listen to every line, then take it into Speak mode.')}
    <div class="section" style="margin-top:1rem">
      ${levels.map((level) => {
        const list = SCENARIOS.filter((s) => s.level === level);
        if (!list.length) return '';
        return `
          <div class="section-head" style="margin-top:1.5rem">
            <h2 style="font-size:1.05rem">${level === 'A1' ? 'Survival' : level === 'A2' ? 'Everyday life' : 'Fluency'} <span class="chip">${level}</span></h2>
            <span class="muted" style="font-size:.8rem">${plural(list.length, 'scenario', 'scenarios')}</span>
          </div>
          <div class="grid">${list.map(scenarioCard).join('')}</div>`;
      }).join('')}
    </div>`;
}

function renderScenario(id) {
  const scenario = SCENARIO_BY_ID[id];
  if (!scenario) {
    app.innerHTML = `<div class="empty"><span class="emoji">🤔</span><h3>Scenario not found</h3><p><a href="#/escenarios">Back to all scenarios</a></p></div>`;
    return;
  }
  store.setLastScenario(scenario.id);
  const phrases = PHRASES_BY_SCENARIO[scenario.id];
  const pct = scenarioStrength(scenario);
  app.innerHTML = `
    ${pageHead(scenario.title, scenario.blurb, { back: { href: '#/escenarios', label: 'All scenarios' } })}
    <div class="chip-row" style="margin:.6rem 0 1rem">
      <span class="chip accent">${scenario.emoji} ${esc(scenario.es)}</span>
      <span class="chip">${esc(scenario.level)}</span>
      <span class="chip">${plural(phrases.length, 'phrase', 'phrases')}</span>
      <span class="chip teal">${pct}% solid</span>
    </div>
    <div class="card tinted" style="margin-bottom:1rem">
      <p style="margin:0;font-size:.9rem"><strong>When you’ll use it:</strong> ${esc(scenario.context)}</p>
    </div>
    <div class="btn-row" style="margin-bottom:1.2rem">
      <a class="btn btn-primary" href="#/repaso/${esc(scenario.id)}">Learn this scenario ${ICONS.arrow}</a>
      <a class="btn" href="#/escuchar">Listen mode</a>
      <a class="btn" href="#/hablar">Speak mode</a>
    </div>
    <div class="phrase-list">
      ${phrases.map((p) => phraseRow(p)).join('')}
    </div>
    <div class="card" style="margin-top:1.1rem;font-size:.86rem">
      <strong>How to work through this list:</strong> play each line twice, repeat it out loud, then tap the mic and try to match it. Anything you get below 60% is worth a second pass. The note under a phrase explains how Spanish really uses it in Spain.
    </div>`;
}

/* -------------------------------- review ------------------------------ */

function startReviewSession(scenarioId = null) {
  const today = store.dayKey();
  const pool = scenarioId ? PHRASES_BY_SCENARIO[scenarioId] || [] : ALL_PHRASES;
  const due = pool.filter((p) => {
    const card = store.getCard(p.id);
    return card && card.due <= today;
  });
  const fresh = pool.filter((p) => !store.getCard(p.id));
  const queue = [...shuffle(due), ...shuffle(fresh).slice(0, scenarioId ? 40 : 12)]
    .slice(0, 25)
    .map((phrase) => phrase.id);
  return { queue, i: 0, revealed: false, xp: 0, rated: 0, counts: { again: 0, hard: 0, good: 0, easy: 0 }, scenarioId };
}

function renderReview(param) {
  if (!reviewSession) reviewSession = startReviewSession(param || null);
  const session = reviewSession;

  if (!session.queue.length) {
    const tomorrow = store.dueTomorrow();
    app.innerHTML = `
      ${pageHead('Review', 'Spaced repetition: each phrase returns just before you’d forget it.')}
      <div class="practice">
        <div class="empty">
          <span class="emoji">✅</span>
          <h3>Todo repasado</h3>
          <p>Nothing is due right now${tomorrow ? ` — ${plural(tomorrow, 'card comes', 'cards come')} back tomorrow` : ''}. Add new phrases from a scenario, or do a listening session.</p>
          <div class="btn-row" style="justify-content:center;margin-top:.8rem">
            <a class="btn btn-primary" href="#/escenarios">Choose a scenario</a>
            <a class="btn" href="#/escuchar">Listen mode</a>
          </div>
        </div>
      </div>`;
    return;
  }

  if (session.i >= session.queue.length) {
    const accuracy = session.rated ? Math.round((session.counts.good + session.counts.easy) / session.rated * 100) : 0;
    const state = store.getState();
    app.innerHTML = `
      <div class="practice">
        <div class="empty">
          <span class="emoji">🎉</span>
          <h3>Session done</h3>
          <p>${plural(session.queue.length, 'phrase', 'phrases')} reviewed · ${session.xp} XP · ${accuracy}% rated good or easy.</p>
          <div class="stats" style="margin:1.2rem 0">
            <div class="stat accent"><b>${state.streak}</b><span>Day streak</span></div>
            <div class="stat teal"><b>${store.masteredCount()}</b><span>Solid phrases</span></div>
            <div class="stat"><b>${store.dueIds().length}</b><span>Still due</span></div>
          </div>
          <div class="btn-row" style="justify-content:center">
            <a class="btn btn-primary" href="#/repaso" data-restart>Review more ${ICONS.arrow}</a>
            <a class="btn" href="#/escuchar">Listen mode</a>
            <a class="btn btn-ghost" href="#/">Home</a>
          </div>
        </div>
      </div>`;
    return;
  }

  const phrase = ALL_PHRASES.find((p) => p.id === session.queue[session.i]);
  const card = store.getCard(phrase.id);
  const reverse = Boolean(card && card.box >= 2);
  const pct = Math.round((session.i / session.queue.length) * 100);

  app.innerHTML = `
    <div class="practice">
      <div class="practice-head">
        <span class="chip">${session.i + 1} / ${session.queue.length}</span>
        <span class="chip plain">${phrase.emoji} ${esc(phrase.scenarioTitle)}</span>
      </div>
      <div class="progress-track"><i style="width:${pct}%"></i></div>
      <p class="eyebrow">${reverse ? 'English → say it in Spanish' : 'Spanish → meaning'}</p>
      ${reverse
        ? `<div class="en-big">${esc(phrase.en)}</div>
           <p class="hint">Say it out loud in Spanish, then reveal.</p>`
        : `<div class="es-big" lang="es">${esc(phrase.es)}</div>
           <div class="btn-row" style="margin-top:.4rem">
             <button class="btn btn-sm" data-say="${esc(phrase.es)}">${ICONS.play} Play</button>
             <button class="btn btn-sm" data-slow="${esc(phrase.es)}">${ICONS.slow} Slow</button>
           </div>`}
      <div class="divider"></div>
      ${session.revealed
        ? `<div>
             ${reverse
               ? `<div class="es-big" style="color:var(--teal)" lang="es">${esc(phrase.es)}</div>
                  <div class="btn-row"><button class="btn btn-sm" data-say="${esc(phrase.es)}">${ICONS.play} Hear it</button></div>`
               : `<div style="font-size:1.05rem">${esc(phrase.en)}</div>`}
             ${phrase.note ? `<p class="hint" style="margin-top:.6rem"><strong>En España:</strong> ${esc(phrase.note)}</p>` : ''}
             <div class="ratings">
               <button class="rate again" data-rate="again">Again<small>no idea</small></button>
               <button class="rate hard" data-rate="hard">Hard<small>barely</small></button>
               <button class="rate good" data-rate="good">Good<small>got it</small></button>
               <button class="rate easy" data-rate="easy">Easy<small>automatic</small></button>
             </div>
           </div>`
        : `<button class="btn btn-primary btn-lg" data-reveal>Show answer</button>`}
    </div>`;
}

/* -------------------------------- listen ------------------------------ */

function buildListenOptions(phrase) {
  const distractors = sample(
    ALL_PHRASES.filter((p) => p.en !== phrase.en),
    3,
  );
  return shuffle([phrase, ...distractors]);
}

function renderListen() {
  if (!listenSession) {
    listenSession = { queue: sample(ALL_PHRASES, 10), i: 0, correct: 0, answered: false, chosen: null, options: [], spokenFor: null, xp: 0 };
  }
  const session = listenSession;

  if (session.i >= session.queue.length) {
    const pct = Math.round((session.correct / session.queue.length) * 100);
    app.innerHTML = `
      <div class="practice">
        <div class="empty">
          <span class="emoji">${pct >= 80 ? '🎧' : '🔁'}</span>
          <h3>Listening session complete</h3>
          <p>${session.correct} of ${session.queue.length} correct (${pct}%). ${pct >= 80 ? 'Your ear is getting there.' : 'Play each phrase slowly, then again at full speed.'}</p>
          <div class="btn-row" style="justify-content:center;margin-top:1rem">
            <button class="btn btn-primary" data-again>Another ten</button>
            <a class="btn" href="#/hablar">Now say them</a>
            <a class="btn btn-ghost" href="#/">Home</a>
          </div>
        </div>
      </div>`;
    return;
  }

  const phrase = session.queue[session.i];
  if (!session.options.length) session.options = buildListenOptions(phrase);
  if (session.spokenFor !== phrase.id && store.getSettings().autoplay !== false) {
    session.spokenFor = phrase.id;
    setTimeout(() => speak(phrase.es), 220);
  }

  app.innerHTML = `
    <div class="practice">
      <div class="practice-head">
        <span class="chip">${session.i + 1} / ${session.queue.length}</span>
        <span class="chip teal">${session.correct} correct</span>
      </div>
      <div class="progress-track"><i style="width:${Math.round((session.i / session.queue.length) * 100)}%"></i></div>
      <p class="eyebrow">Listen, then choose the meaning</p>
      <div class="btn-row" style="margin-bottom:.4rem">
        <button class="btn" data-say="${esc(phrase.es)}">${ICONS.play} Play again</button>
        <button class="btn" data-slow="${esc(phrase.es)}">${ICONS.slow} Slower</button>
      </div>
      <p class="hint">${sttSupported ? 'You can also say it back afterwards in Speak mode.' : ''}</p>
      <div class="options">
        ${session.options.map((option, index) => {
          let cls = '';
          if (session.answered) {
            const isCorrect = option.en === phrase.en;
            const isChosen = session.chosen === index;
            if (isCorrect) cls = 'correct';
            else if (isChosen) cls = 'wrong';
          }
          return `<button class="option ${cls}" data-opt="${index}" ${session.answered ? 'disabled' : ''}>
            ${esc(option.en)}<span class="sub">${esc(option.scenarioTitle)}</span>
          </button>`;
        }).join('')}
      </div>
      ${session.answered ? `
        <div class="feedback ${session.chosen !== null && session.options[session.chosen].en === phrase.en ? 'ok' : 'bad'}">
          <strong>${session.chosen !== null && session.options[session.chosen].en === phrase.en ? '¡Correcto!' : 'Not quite.'}</strong>
          <div style="margin-top:.25rem" lang="es">${esc(phrase.es)}</div>
          ${phrase.note ? `<div style="margin-top:.3rem">${esc(phrase.note)}</div>` : ''}
        </div>
        <div class="btn-row" style="margin-top:1rem">
          <button class="btn btn-primary" data-next>Next ${ICONS.arrow}</button>
          <button class="btn btn-ghost" data-say="${esc(phrase.es)}">${ICONS.play} Hear it again</button>
        </div>` : ''}
    </div>`;
}

/* --------------------------------- speak ------------------------------ */

function renderSpeak() {
  if (!speakSession || speakSession.scenarioId !== speakScenarioId) {
    speakSession = {
      scenarioId: speakScenarioId,
      queue: shuffle(PHRASES_BY_SCENARIO[speakScenarioId] || ALL_PHRASES),
      i: 0,
      revealed: false,
      result: null,
      listening: false,
      done: 0,
    };
  }
  const session = speakSession;
  const scenario = SCENARIO_BY_ID[speakScenarioId];

  const picker = `
    <div class="settings-row" style="max-width:420px;margin:0 auto 1rem">
      <label for="speak-scenario">Scenario</label>
      <select id="speak-scenario">
        ${SCENARIOS.map((s) => `<option value="${esc(s.id)}" ${s.id === speakScenarioId ? 'selected' : ''}>${esc(s.title)} · ${esc(s.level)}</option>`).join('')}
      </select>
    </div>`;

  if (session.i >= session.queue.length) {
    app.innerHTML = `
      ${pageHead('Speak', 'Say the line, get scored, hear the model. Speaking is the only skill that transfers to the dinner table.')}
      ${picker}
      <div class="practice">
        <div class="empty">
          <span class="emoji">🗣</span>
          <h3>Scenario finished</h3>
          <p>You worked through all ${session.queue.length} lines of ${esc(scenario?.title || 'this scenario')}. Now close the laptop and say three of them to a real person today.</p>
          <div class="btn-row" style="justify-content:center;margin-top:1rem">
            <button class="btn btn-primary" data-again>Go again</button>
            <a class="btn" href="#/escenario/${esc(speakScenarioId)}">See the phrases</a>
          </div>
        </div>
      </div>`;
    return;
  }

  const phrase = session.queue[session.i];
  const band = session.result ? scoreBand(session.result.score) : null;

  app.innerHTML = `
    ${pageHead('Speak', 'You get the English. Say it in Spanish into the microphone, then compare with the model.')}
    ${picker}
    <div class="practice">
      <div class="practice-head">
        <span class="chip">${session.i + 1} / ${session.queue.length}</span>
        <span class="chip plain">${phrase.emoji} ${esc(phrase.scenarioTitle)}</span>
      </div>
      <div class="progress-track"><i style="width:${Math.round((session.i / session.queue.length) * 100)}%"></i></div>
      <p class="eyebrow">Say this in Spanish</p>
      <div class="en-big">${esc(phrase.en)}</div>
      <p class="hint">${esc(scenario?.context || '')}</p>

      <div class="btn-row" style="margin-top:.9rem">
        ${session.revealed
          ? `<button class="btn" data-say="${esc(phrase.es)}">${ICONS.play} Model audio</button>
             <button class="btn" data-slow="${esc(phrase.es)}">${ICONS.slow} Slow</button>`
          : `<button class="btn" data-reveal>Show the Spanish</button>`}
        ${sttSupported ? `<button class="btn btn-primary" data-mic ${session.listening ? 'disabled' : ''}>${ICONS.mic} ${session.listening ? 'Listening…' : 'Speak'}</button>` : ''}
      </div>

      ${!sttSupported ? `<div class="callout" style="margin-top:1rem">${sttBrowserHint} You can still reveal the phrase, play the model and mark yourself honestly.</div>` : ''}

      ${session.revealed ? `
        <div class="divider"></div>
        <p class="eyebrow">The Spanish</p>
        <div class="es-big" lang="es">${esc(phrase.es)}</div>
        ${phrase.note ? `<p class="hint"><strong>En España:</strong> ${esc(phrase.note)}</p>` : ''}
      ` : ''}

      ${session.result ? `
        <div class="feedback ${band.tone}">
          <strong>${session.result.score}% · ${esc(band.label)}</strong> — heard “${esc(session.result.heard)}”
          <div class="chip-row" style="margin-top:.45rem">${marksHTML(phrase.es, session.result)}</div>
          <div style="margin-top:.35rem">${esc(band.message)}</div>
        </div>` : ''}

      ${session.result || session.revealed ? `
        <div class="btn-row" style="margin-top:1rem">
          ${sttSupported ? `<button class="btn" data-mic>${ICONS.mic} Try again</button>` : ''}
          <button class="btn btn-teal" data-known>I can say this ${ICONS.arrow}</button>
          <button class="btn btn-ghost" data-skip>Next phrase</button>
        </div>` : ''}
    </div>`;
}

/* --------------------------------- verbs ------------------------------ */

function newVerbQuestion() {
  const verb = pick(VERBS);
  const tenseKeys = Object.keys(verb.tenses);
  const tense = pick(tenseKeys);
  const forms = verb.tenses[tense];
  const person = (Math.random() * forms.length) | 0;
  const correct = forms[person];
  const options = shuffle([correct, ...sample(forms.filter((f, i) => i !== person && f !== correct), 3)]);
  return { verb, tense, person, correct, options, answered: false, chosen: null };
}

function renderVerbs() {
  const verb = VERBS.find((v) => v.inf === selectedVerb) || VERBS[0];
  if (!verbQuestion) verbQuestion = newVerbQuestion();
  const q = verbQuestion;
  const persons = verb.persons || PERSONS;
  const tenses = Object.keys(verb.tenses);

  app.innerHTML = `
    ${pageHead('Verbs', 'Sixteen verbs cover most of daily conversation. Learn the shape, then drill the form until it comes out without thinking.')}

    <div class="verb-picker" role="group" aria-label="Choose a verb">
      ${VERBS.map((v) => `<button data-verb="${esc(v.inf)}" class="${v.inf === verb.inf ? 'active' : ''}">${esc(v.inf)}</button>`).join('')}
    </div>

    <div class="card" style="margin-bottom:1.1rem">
      <h2 style="font-size:1.5rem;margin-bottom:.15rem" lang="es">${esc(verb.inf)}</h2>
      <p class="muted" style="font-size:.88rem;margin-bottom:.55rem">${esc(verb.en)} · <span class="chip">${esc(verb.group)}</span></p>
      <p style="font-size:.88rem;margin:0">${esc(verb.note)}</p>
    </div>

    <div class="table-wrap" style="margin-bottom:1.4rem">
      <table>
        <thead>
          <tr><th>Tense</th>${(verb.persons || PERSONS).map((p) => `<th>${esc(p)}</th>`).join('')}</tr>
        </thead>
        <tbody>
          ${tenses.map((tense) => `
            <tr>
              <th scope="row" style="text-transform:none;letter-spacing:0;font-size:.82rem">${esc(TENSE_LABELS[tense] || tense)}</th>
              ${verb.tenses[tense].map((form) => `<td class="es-word" lang="es">${esc(form)}</td>`).join('')}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="practice" style="margin:0 0 1.4rem">
      <div class="practice-head">
        <span class="chip">Drill</span>
        <span class="chip plain">${esc(persons[q.person])} · ${esc(TENSE_LABELS[q.tense])}</span>
      </div>
      <p class="eyebrow">Choose the right form</p>
      <div class="es-big" style="font-size:1.5rem" lang="es">${esc(q.verb.inf)}</div>
      <p class="hint">${esc(TENSE_HINTS[q.tense] || '')}</p>
      <div class="options">
        ${q.options.map((option, index) => {
          let cls = '';
          if (q.answered) {
            if (option === q.correct) cls = 'correct';
            else if (q.chosen === index) cls = 'wrong';
          }
          return `<button class="option ${cls}" data-vopt="${index}" ${q.answered ? 'disabled' : ''}>${esc(option)}</button>`;
        }).join('')}
      </div>
      ${q.answered ? `
        <div class="feedback ${q.chosen !== null && q.options[q.chosen] === q.correct ? 'ok' : 'bad'}">
          <strong>${q.chosen !== null && q.options[q.chosen] === q.correct ? '¡Bien!' : 'Correct answer:'}</strong>
          <span lang="es">${esc(persons[q.person])} ${esc(q.correct)}</span>
          <div style="margin-top:.25rem;font-size:.83rem">${esc(q.verb.inf)} — ${esc(TENSE_LABELS[q.tense])} · ${esc(q.verb.en)}</div>
        </div>
        <div class="btn-row" style="margin-top:.9rem">
          <button class="btn btn-primary" data-vnext>Next ${ICONS.arrow}</button>
          <a class="btn btn-ghost" href="#/repaso">Review phrases</a>
        </div>` : ''}
    </div>`;
}

/* --------------------------------- guide ------------------------------ */

function detailsBlock(item, index) {
  const body = item.body.map((line) => `<p>${line}</p>`).join('');
  return `
    <details class="guide" ${index === 0 ? 'open' : ''}>
      <summary>${esc(item.title)}</summary>
      <div class="body">${body}</div>
    </details>`;
}

function renderGuide() {
  app.innerHTML = `
    ${pageHead('Guide', 'The sounds, the grammar and the vocabulary that make Castilian Spanish click. Read one section, then use it the same day.')}

    <section class="section">
      <div class="section-head"><h2>Pronunciation</h2><span class="chip">Say it out loud</span></div>
      ${PRONUNCIATION.map(detailsBlock).join('')}
    </section>

    <section class="section">
      <div class="section-head"><h2>Grammar that matters</h2><span class="chip">13 essentials</span></div>
      ${GRAMMAR.map(detailsBlock).join('')}
    </section>

    <section class="section">
      <div class="section-head"><h2>Spain vs. Latin America</h2></div>
      <p class="muted" style="font-size:.86rem">Your wife’s family will use the left-hand column. The right is what you’ll hear in series and Latin American films.</p>
      <div class="table-wrap">
        <table>
          <thead><tr><th>España</th><th>English</th><th>Latinoamérica</th></tr></thead>
          <tbody>
            ${SPAIN_VOCAB.map(([spain, english, latam]) => `
              <tr>
                <td class="es-word" lang="es">${esc(spain)}</td>
                <td>${esc(english)}</td>
                <td class="pron">${esc(latam)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>Family vocabulary</h2><span class="chip accent">La familia</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Español</th><th>English</th></tr></thead>
          <tbody>
            ${FAMILY_VOCAB.map(([es, en]) => `<tr><td class="es-word" lang="es">${esc(es)}</td><td>${esc(en)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </section>

    <section class="section">
      <div class="card tinted">
        <h3>Five habits that beat any app</h3>
        <ul class="check-list">
          <li>Ask for the correction you can handle: “¿Me corriges cuando digo algo mal?”</li>
          <li>Watch Spanish series with Spanish subtitles (not English) for 20 minutes a day.</li>
          <li>Repeat what you hear under your breath — shadowing trains mouth and ear together.</li>
          <li>Keep one notebook of phrases that failed you in real life. Add them to Review.</li>
          <li>Speak before you feel ready. Fluency is tolerance for mistakes, not the absence of them.</li>
        </ul>
      </div>
    </section>`;
}

/* -------------------------------- settings ---------------------------- */

function renderSettings() {
  const settings = store.getSettings();
  const voices = spanishVoices();
  const states = store.getState();
  const lvl = store.level();

  app.innerHTML = `
    ${pageHead('Settings', 'Audio, speed and your saved progress. Everything stays on this device.')}

    <div class="card" style="max-width:640px">
      <div class="settings-row">
        <label for="voice">Spanish voice</label>
        <select id="voice">
          <option value="">Automatic (best Spanish voice)</option>
          ${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${settings.voiceURI === v.voiceURI ? 'selected' : ''}>${esc(v.name)} — ${esc(v.lang)}</option>`).join('')}
        </select>
        <span class="hint">${voices.length ? `${voices.length} Spanish voice${voices.length === 1 ? '' : 's'} found on this device.` : 'No Spanish voice found. Install one in your OS language settings, then reload.'}</span>
      </div>

      <div class="settings-row">
        <label for="rate">Normal speed — <span id="rate-value">${Number(settings.rate).toFixed(2)}×</span></label>
        <input id="rate" type="range" min="0.6" max="1.2" step="0.05" value="${settings.rate}">
        <span class="hint">Native Spanish is around 1×. Slow down to 0.8× while a phrase is new.</span>
      </div>

      <div class="settings-row">
        <label for="slow-rate">“Slow” button speed — <span id="slow-value">${Number(settings.slowRate).toFixed(2)}×</span></label>
        <input id="slow-rate" type="range" min="0.4" max="0.9" step="0.05" value="${settings.slowRate}">
      </div>

      <div class="settings-row">
        <label style="display:flex;align-items:center;gap:.5rem;font-weight:600">
          <input type="checkbox" id="autoplay" ${settings.autoplay !== false ? 'checked' : ''}>
          Play audio automatically in Listen mode
        </label>
      </div>

      <hr>
      <div class="stats" style="margin:0 0 .8rem">
        <div class="stat"><b>${states.xp}</b><span>XP</span></div>
        <div class="stat"><b>${store.reviewsTotal()}</b><span>Reviews</span></div>
        <div class="stat"><b>${lvl.label}</b><span>Level</span></div>
      </div>
      <p class="hint" style="margin-bottom:.7rem">${sttSupported ? 'Microphone scoring is available in this browser.' : sttBrowserHint}</p>
      <button class="btn" data-reset style="color:#8d2a22;border-color:#ecc3bf">Reset all progress</button>
    </div>`;
}

/* -------------------------------- router ------------------------------ */

const VIEWS = {
  '': renderHome,
  home: renderHome,
  escenarios: renderScenarios,
  escenario: renderScenario,
  repaso: renderReview,
  escuchar: renderListen,
  hablar: renderSpeak,
  verbos: renderVerbs,
  guia: renderGuide,
  ajustes: renderSettings,
};

function parseRoute() {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  const [name, ...rest] = raw.split('/');
  return { name: name || '', param: rest.join('/') || null };
}

function render() {
  stopSpeaking();
  const { name, param } = parseRoute();
  const key = VIEWS[name] ? name : '';
  currentRoute = key;

  if (key !== 'repaso') reviewSession = null;
  if (key !== 'escuchar') listenSession = null;
  if (key !== 'hablar') {
    speakSession = null;
    speakScenarioId = speakScenarioId || 'familia';
  }
  if (key !== 'verbos') verbQuestion = null;

  try {
    VIEWS[key](param);
  } catch (error) {
    console.error(error);
    app.innerHTML = `<div class="empty"><span class="emoji">😵</span><h3>Something broke on this screen</h3><p>${esc(error.message)}</p><p><a href="#/">Go home</a></p></div>`;
  }

  setActive(name);
  renderHeader();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

window.addEventListener('hashchange', render);

/* ----------------------------- delegation ---------------------------- */

document.addEventListener('click', async (event) => {
  const target = event.target;

  const say = target.closest('[data-say]');
  if (say) {
    speak(say.dataset.say);
    return;
  }

  const slow = target.closest('[data-slow]');
  if (slow) {
    speak(slow.dataset.slow, { rate: store.getSettings().slowRate });
    return;
  }

  const check = target.closest('[data-check]');
  if (check) {
    const id = check.dataset.check;
    const resultEl = check.closest('.phrase')?.querySelector(`[data-result="${id}"]`);
    if (resultEl) await checkPhrase(id, check, resultEl);
    return;
  }

  /* Review */
  const reveal = target.closest('[data-reveal]');
  if (reveal && reviewSession) {
    reviewSession.revealed = true;
    const phrase = ALL_PHRASES.find((p) => p.id === reviewSession.queue[reviewSession.i]);
    renderReview();
    if (phrase) {
      const card = store.getCard(phrase.id);
      if (card && card.box >= 2) speak(phrase.es);
    }
    return;
  }

  if (target.closest('[data-restart]')) {
    reviewSession = null;
    renderReview();
    renderHeader();
    return;
  }

  const rate = target.closest('[data-rate]');
  if (rate && reviewSession) {
    const phrase = ALL_PHRASES.find((p) => p.id === reviewSession.queue[reviewSession.i]);
    if (!phrase) return;
    const rating = rate.dataset.rate;
    const result = store.review(phrase.id, rating);
    reviewSession.xp += result.gained;
    reviewSession.rated += 1;
    reviewSession.counts[rating] += 1;
    reviewSession.i += 1;
    reviewSession.revealed = false;
    renderReview();
    renderHeader();
    return;
  }

  /* Listen */
  const option = target.closest('[data-opt]');
  if (option && listenSession && !listenSession.answered) {
    const phrase = listenSession.queue[listenSession.i];
    const index = Number(option.dataset.opt);
    const chosen = listenSession.options[index];
    listenSession.answered = true;
    listenSession.chosen = index;
    const correct = chosen.en === phrase.en;
    if (correct) {
      listenSession.correct += 1;
      listenSession.xp += 5;
      store.awardXp(5);
    } else {
      listenSession.xp += 1;
      store.awardXp(1);
    }
    renderListen();
    renderHeader();
    return;
  }

  if (target.closest('[data-next]') && listenSession) {
    listenSession.i += 1;
    listenSession.answered = false;
    listenSession.chosen = null;
    listenSession.spokenFor = null;
    const next = listenSession.queue[listenSession.i];
    listenSession.options = next ? buildListenOptions(next) : [];
    renderListen();
    return;
  }

  if (target.closest('[data-again]') && listenSession) {
    listenSession = { queue: sample(ALL_PHRASES, 10), i: 0, correct: 0, answered: false, chosen: null, options: [], spokenFor: null, xp: 0 };
    const first = listenSession.queue[0];
    listenSession.options = buildListenOptions(first);
    renderListen();
    return;
  }

  /* Speak */
  const mic = target.closest('[data-mic]');
  if (mic && speakSession) {
    if (speakSession.listening) return;
    if (!sttSupported) {
      toast(sttBrowserHint, 3200);
      return;
    }
    const phrase = speakSession.queue[speakSession.i];
    speakSession.listening = true;
    speakSession.result = null;
    renderSpeak();
    try {
      const { alternatives } = await listenOnce();
      if (!alternatives.length) {
        toast('I didn’t catch that. Try again and speak straight after tapping.', 3000);
      } else {
        const result = scoreAttempt(phrase.es, alternatives);
        speakSession.result = result;
        speakSession.revealed = true;
        if (result.score >= 80) store.awardXp(8);
        else if (result.score >= 50) store.awardXp(4);
        else store.awardXp(1);
      }
    } catch (error) {
      const message = error.message === 'not-allowed' || error.message === 'service-not-allowed'
        ? 'Microphone blocked. Allow microphone access for this site in your browser settings.'
        : error.message === 'no-speech'
          ? 'I didn’t hear anything — tap Speak and start talking.'
          : 'The microphone stopped. Try again.';
      toast(message, 3600);
    } finally {
      speakSession.listening = false;
      renderSpeak();
      renderHeader();
    }
    return;
  }

  const speakReveal = target.closest('[data-reveal]');
  if (speakReveal && speakSession) {
    speakSession.revealed = true;
    const phrase = speakSession.queue[speakSession.i];
    renderSpeak();
    speak(phrase.es);
    return;
  }

  if (target.closest('[data-known]') && speakSession) {
    store.awardXp(6);
    speakSession.revealed = false;
    speakSession.result = null;
    speakSession.i += 1;
    renderSpeak();
    renderHeader();
    return;
  }

  if (target.closest('[data-skip]') && speakSession) {
    speakSession.revealed = true;
    speakSession.result = null;
    speakSession.i += 1;
    renderSpeak();
    return;
  }

  if (target.closest('[data-again]') && currentRoute === 'hablar' && speakSession) {
    speakSession = null;
    renderSpeak();
    return;
  }

  /* Verbs */
  const verbBtn = target.closest('[data-verb]');
  if (verbBtn) {
    selectedVerb = verbBtn.dataset.verb;
    verbQuestion = null;
    renderVerbs();
    return;
  }

  const vopt = target.closest('[data-vopt]');
  if (vopt && verbQuestion && !verbQuestion.answered) {
    const index = Number(vopt.dataset.vopt);
    verbQuestion.chosen = index;
    verbQuestion.answered = true;
    store.awardXp(verbQuestion.options[index] === verbQuestion.correct ? 5 : 1);
    renderVerbs();
    renderHeader();
    return;
  }

  if (target.closest('[data-vnext]')) {
    verbQuestion = newVerbQuestion();
    renderVerbs();
    return;
  }

  /* Settings */
  if (target.closest('[data-reset]')) {
    if (confirm('Delete all progress on this device? This cannot be undone.')) {
      store.resetProgress();
      reviewSession = null;
      listenSession = null;
      speakSession = null;
      verbQuestion = null;
      toast('Progress reset.');
      renderSettings();
      renderHeader();
    }
    return;
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;

  if (target.id === 'speak-scenario') {
    speakScenarioId = target.value;
    speakSession = null;
    renderSpeak();
    return;
  }

  if (target.id === 'voice') {
    store.setSetting('voiceURI', target.value);
    toast('Voice saved.');
    speak('Buenos días. Vamos a practicar español.');
    return;
  }

  if (target.id === 'autoplay') {
    store.setSetting('autoplay', target.checked);
    return;
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'rate') {
    store.setSetting('rate', Number(target.value));
    const label = document.getElementById('rate-value');
    if (label) label.textContent = `${Number(target.value).toFixed(2)}×`;
  }
  if (target.id === 'slow-rate') {
    store.setSetting('slowRate', Number(target.value));
    const label = document.getElementById('slow-value');
    if (label) label.textContent = `${Number(target.value).toFixed(2)}×`;
  }
});

/* -------------------------------- boot -------------------------------- */

initVoices(() => {
  if (currentRoute === 'ajustes') renderSettings();
});

if (!location.hash) history.replaceState(null, '', '#/');
render();
