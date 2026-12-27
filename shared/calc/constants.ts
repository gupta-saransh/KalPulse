/** Energy in one kilogram of body weight change. A common approximation. */
export const KCAL_PER_KG = 7700;

/** Safety limits. Targets are always clamped to these. */
export const MAX_DAILY_DEFICIT_KCAL = 500;
export const MAX_WEEKLY_LOSS_FRACTION = 0.01;
export const MIN_TARGET_KCAL = { male: 1500, female: 1200 } as const;

/** Below this BMI no deficit is applied, whatever the goal says. */
export const MIN_HEALTHY_BMI = 18.5;

/** Indian guideline cutoffs. */
export const BMI_OVERWEIGHT_IN = 23;
export const BMI_OBESE_IN = 25;

export const ACTIVITY_FACTORS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very: 1.725,
} as const;

export const TREND_WINDOW_DAYS = 7;

export const CORRECTED_MIN_DAYS = 21;
export const CORRECTED_MIN_COMPLETE_FRACTION = 0.8;
export const CORRECTED_MIN_WEIGH_INS = 6;
export const CORRECTED_MAX_WEIGH_IN_GAP_DAYS = 7;
/** Estimates outside this range of the formula figure are ignored. */
export const CORRECTED_PLAUSIBLE_RANGE = { min: 0.6, max: 1.6 } as const;

export const VERDICT_MIN_DAYS = 14;
export const VERDICT_MAX_DAYS = 21;
export const VERDICT_MIN_WEIGH_INS = 5;
/** The verdict tolerance is the larger of these two. */
export const VERDICT_TOLERANCE_KG_PER_WEEK = 0.1;
export const VERDICT_TOLERANCE_FRACTION = 0.35;

export const REST_DAYS_PER_WEEK = 2;
