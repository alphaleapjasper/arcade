// Pulse bests: one record per song and difficulty. A new top score replaces the score, grade and
// accuracy, but stars, Full Combo and All Perfect are each the best ever reached, so a high-scoring
// run with Fever but a miss can't take away a Full Combo or a star. A failed run never counts.

/** The record to keep after result r, and whether r set a new top score. */
export function mergeBest(prev, r) {
  if (r.failed) return { record: prev ?? null, isNew: false };
  const isNew = !prev || r.score > prev.score;
  const top = isNew ? { score: r.score, grade: r.grade, acc: r.accuracy } : { score: prev.score, grade: prev.grade, acc: prev.acc };
  const record = {
    ...top,
    fc: !!(prev?.fc || r.fullCombo),
    ap: !!(prev?.ap || r.allPerfect),
    stars: Math.max(prev?.stars | 0, r.stars | 0),
  };
  return { record, isNew };
}
