// Tier spec shared by the bank generator and tests: one source of truth for
// the clue bands and the technique ratings each difficulty must satisfy.
// A rating of null means the human-technique arsenal could not finish the
// puzzle without a guess, which is what earns 'expert'.

export const TIERS = [
  { difficulty: 'easy', clues: [32, 36], ratings: ['naked-single'], target: 34, symmetric: true },
  { difficulty: 'medium', clues: [28, 31], ratings: ['hidden-single'], target: 30, symmetric: true },
  { difficulty: 'hard', clues: [24, 27], ratings: ['hidden-single', 'naked-pair'], target: 26, symmetric: true },
  { difficulty: 'expert', clues: [22, 24], ratings: [null], target: 23, symmetric: false },
];
