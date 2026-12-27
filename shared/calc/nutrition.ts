export interface Macros {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface Portion extends Macros {
  quantity: number;
  grams: number;
}

export interface Per100g {
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function fromPer100g(food: Per100g, grams: number): Macros {
  const f = grams / 100;
  return {
    kcal: Math.round(food.kcalPer100g * f),
    proteinG: round1(food.proteinPer100g * f),
    carbsG: round1(food.carbsPer100g * f),
    fatG: round1(food.fatPer100g * f),
  };
}

function scale<T extends Portion>(base: T, factor: number, patch: Partial<Portion>): T {
  return {
    ...base,
    grams: round1(base.grams * factor),
    kcal: Math.round(base.kcal * factor),
    proteinG: round1(base.proteinG * factor),
    carbsG: round1(base.carbsG * factor),
    fatG: round1(base.fatG * factor),
    ...patch,
  };
}

/**
 * New quantity, everything else in proportion. `base` should be the item as it
 * was first loaded, so repeated edits do not collect rounding errors.
 */
export function withQuantity<T extends Portion>(base: T, quantity: number): T {
  if (base.quantity <= 0) return { ...base, quantity };
  return scale(base, quantity / base.quantity, { quantity });
}

/** New weight for the same quantity. Energy and macros follow the weight. */
export function withGrams<T extends Portion>(base: T, grams: number): T {
  if (base.grams <= 0) return { ...base, grams };
  return scale(base, grams / base.grams, { grams, quantity: base.quantity });
}

export function sumMacros(items: Macros[]): Macros {
  const t = items.reduce(
    (a, i) => ({
      kcal: a.kcal + i.kcal,
      proteinG: a.proteinG + i.proteinG,
      carbsG: a.carbsG + i.carbsG,
      fatG: a.fatG + i.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  return { kcal: Math.round(t.kcal), proteinG: round1(t.proteinG), carbsG: round1(t.carbsG), fatG: round1(t.fatG) };
}
