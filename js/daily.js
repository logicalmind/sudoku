// Today's puzzle: one fixed puzzle per calendar day, chosen from the shipped
// bank so it needs no solver at runtime. Everyone on the same date gets the same
// grid; the tier rotates through the bank so dailies do not all feel alike.

import { PUZZLES, DIFFICULTIES } from './puzzles.js';

/** Local calendar date as YYYY-MM-DD. Local, not UTC: "today" means the player's day. */
function dateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function labelForDate(date) {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * FNV-1a over the date string — stable across sessions and machines — followed
 * by `mix`, because raw FNV-1a is not avalanche-mixed: consecutive date strings
 * differ in a handful of low bits, so `h % 4` and `h % list.length` track each
 * other and only a narrow diagonal of the (tier, index) grid ever gets picked.
 */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return mix(h);
}

/** murmur3's 32-bit finalizer: spreads every input bit across the whole word. */
function mix(h) {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/** The daily spec for `now`, ready to hand to `new Game(...)`. */
export function dailySpec(now = new Date()) {
  const key = dateKey(now);
  // One hash, two disjoint answers: the tier takes the low bits, the slot takes
  // everything above them. Two independent hashes of the same date correlated
  // again in practice (`slot:` is a constant prefix), which left most of the
  // bank unreachable; `n % tiers` and `floor(n / tiers) % list.length` do not.
  const n = hash(key);
  const tier = DIFFICULTIES[n % DIFFICULTIES.length];
  const list = PUZZLES[tier];
  const index = Math.floor(n / DIFFICULTIES.length) % list.length;
  const [puzzle, solution] = list[index];
  return {
    puzzle,
    solution,
    key: `daily:${key}`,
    difficulty: tier,
    label: labelForDate(now),
  };
}
