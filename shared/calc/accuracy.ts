export interface AccuracyMeal {
  aiKcal: number;
  finalKcal: number;
}

export interface Accuracy {
  meals: number;
  /** Average size of the correction, as a share of the corrected total. */
  averageErrorPct: number;
  /** Positive means the AI guessed high on average. */
  biasPct: number;
}

/** Compares what the AI first said with what was saved. */
export function aiAccuracy(meals: AccuracyMeal[]): Accuracy | null {
  const usable = meals.filter((m) => m.finalKcal > 0);
  if (usable.length === 0) return null;
  const errors = usable.map((m) => (m.aiKcal - m.finalKcal) / m.finalKcal);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    meals: usable.length,
    averageErrorPct: Math.round(mean(errors.map(Math.abs)) * 100),
    biasPct: Math.round(mean(errors) * 100) + 0,
  };
}
