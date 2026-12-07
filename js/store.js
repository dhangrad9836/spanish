// Progress storage + spaced repetition (Leitner boxes over 8 levels).
// Everything lives in localStorage so the app works with no backend.

const KEY = 'fluidez.v1';
const DAY = 24 * 60 * 60 * 1000;

// Days until the next review, indexed by box.
const INTERVALS = [0, 1, 3, 7, 16, 35, 60, 90];
const BOX_MAX = INTERVALS.length - 1;

const DEFAULTS = {
  cards: {},          // id -> { box, due, reps, lapses, last, correct }
  xp: 0,
  streak: 0,
  lastStudy: null,
  days: {},           // 'YYYY-MM-DD' -> reviews completed that day
  lastScenario: null,
  settings: { rate: 0.95, slowRate: 0.6, voiceURI: '', autoplay: true },
};

export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const saved = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULTS),
      ...saved,
      cards: saved.cards && typeof saved.cards === 'object' ? saved.cards : {},
      days: saved.days && typeof saved.days === 'object' ? saved.days : {},
      settings: { ...DEFAULTS.settings, ...(saved.settings || {}) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

let state = load();

export const getState = () => state;
export const getSettings = () => state.settings;

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked — progress still works for this session */
  }
}

export function getCard(id) {
  return state.cards[id] || null;
}

export function isDue(card, today = dayKey()) {
  return Boolean(card) && card.due <= today;
}

export function dueIds(today = dayKey()) {
  return Object.entries(state.cards)
    .filter(([, c]) => c && c.due <= today)
    .sort((a, b) => (a[1].due < b[1].due ? -1 : 1))
    .map(([id]) => id);
}

export function seenCount() {
  return Object.keys(state.cards).length;
}

export function masteredCount() {
  return Object.values(state.cards).filter((c) => c && c.box >= 4).length;
}

/** A card's memory strength 0–1 for showing progress on scenario cards. */
export function cardStrength(id) {
  const c = state.cards[id];
  if (!c) return 0;
  return Math.min(1, 0.12 + (c.box / BOX_MAX) * 0.88);
}

export function newCard(id) {
  state.cards[id] = { box: 0, due: dayKey(), reps: 0, lapses: 0, last: null, correct: 0 };
  return state.cards[id];
}

export function ensureCard(id) {
  return state.cards[id] || newCard(id);
}

/**
 * Grade a card. rating: 'again' | 'hard' | 'good' | 'easy'
 * Returns { box, nextDue, gained }.
 */
export function review(id, rating) {
  const card = ensureCard(id);
  const today = new Date();
  let gained = 0;

  if (rating === 'again') {
    card.box = Math.max(0, card.box - 1);
    card.lapses += 1;
    card.due = dayKey(today);
    gained = 2;
  } else if (rating === 'hard') {
    card.box = Math.max(1, card.box);
    card.due = dayKey(new Date(today.getTime() + INTERVALS[card.box] * DAY));
    gained = 5;
  } else if (rating === 'good') {
    card.box = Math.min(BOX_MAX, card.box + 1);
    card.due = dayKey(new Date(today.getTime() + INTERVALS[card.box] * DAY));
    card.correct += 1;
    gained = 8;
  } else {
    card.box = Math.min(BOX_MAX, card.box + 2);
    card.due = dayKey(new Date(today.getTime() + INTERVALS[card.box] * DAY));
    card.correct += 1;
    gained = 11;
  }

  card.reps += 1;
  card.last = new Date().toISOString();
  state.xp += gained;
  touchToday(gained);
  save();
  return { box: card.box, nextDue: card.due, gained };
}

/** Count a practice answer outside the SRS scheduler (quizzes, speaking). */
export function awardXp(amount) {
  state.xp += Math.max(0, amount);
  touchToday(amount);
  save();
}

function touchToday(gained) {
  const today = dayKey();
  state.days[today] = (state.days[today] || 0) + 1;
  if (state.lastStudy === today) return;
  const yesterday = dayKey(new Date(Date.now() - DAY));
  state.streak = state.lastStudy === yesterday ? state.streak + 1 : 1;
  state.lastStudy = today;
  save();
}

/** Reviews completed today. */
export function reviewsToday() {
  return state.days[dayKey()] || 0;
}

export function dueTomorrow() {
  const tomorrow = dayKey(new Date(Date.now() + DAY));
  return Object.values(state.cards).filter((c) => c && c.due === tomorrow).length;
}

export function setSetting(key, value) {
  state.settings[key] = value;
  save();
}

export function setLastScenario(id) {
  state.lastScenario = id;
  save();
}

export function resetProgress() {
  state = structuredClone(DEFAULTS);
  save();
}

/** Rough level from XP, phrased like the CEFR bands learners recognise. */
export function level() {
  const xp = state.xp;
  if (xp < 150) return { label: 'A1', name: 'Primeros pasos', next: 150 };
  if (xp < 500) return { label: 'A1+', name: 'Supervivencia', next: 500 };
  if (xp < 1200) return { label: 'A2', name: 'Vida diaria', next: 1200 };
  if (xp < 2500) return { label: 'B1', name: 'Conversación', next: 2500 };
  if (xp < 4500) return { label: 'B2', name: 'Fluidez', next: 4500 };
  return { label: 'C1', name: 'Confianza', next: null };
}

export function reviewsTotal() {
  return Object.values(state.cards).reduce((sum, c) => sum + (c.reps || 0), 0);
}
