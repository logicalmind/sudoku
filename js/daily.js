// Today's puzzle: one fixed puzzle per calendar day, chosen from the shipped
// bank so it needs no solver at runtime. Everyone on the same date gets the same
// grid; the tier rotates through the bank so dailies do not all feel alike.

import { PUZZLES } from './puzzles.js';

/** Local calendar date as YYYY-MM-DD. Local, not UTC: "today" means the player's day. */
function dateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function tierForDate(key) {
  return TIERS[hash(key) % TIERS.length];
}

function labelForDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const TIERS = ['easy', 'medium', 'hard', 'expert'];

/** FNV-1a over the date string — stable across sessions and machines. */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** The daily spec for `now`, ready to hand to `new Game(...)`. */
export function dailySpec(now = new Date()) {
  const key = dateKey(now);
  const tier = tierForDate(key);
  const list = PUZZLES[tier];
  const index = hash(`slot:${key}`) % list.length;
  const [puzzle, solution] = list[index];
  return {
    puzzle,
    solution,
    key: `daily:${key}`,
    difficulty: tier,
    label: labelForDate(key),
  };
}
