import { useState, type ReactNode } from "react";
import { Sheet } from "./ui.js";

/** Every formula in the app, in plain words. */
const TEXT = {
  target: {
    title: "Your daily target",
    body: (
      <>
        <p>Resting energy uses the Mifflin-St Jeor formula:</p>
        <p className="num bg-raise p-3 rounded-lg">10 × weight in kg + 6.25 × height in cm − 5 × age, then + 5 for men or − 161 for women</p>
        <p>That is multiplied by your activity level: 1.2, 1.375, 1.55 or 1.725. The result is your maintenance.</p>
        <p>One kilogram is about 7,700 kcal, so your chosen pace × 7,700 ÷ 7 comes off maintenance each day.</p>
        <p>Limits always apply: at most 500 kcal below maintenance, at most 1% of body weight a week, never under 1,500 kcal for men or 1,200 for women, and no deficit below a BMI of 18.5.</p>
        <p>Burned calories are shown but not added to your food budget. A high day does not change tomorrow.</p>
      </>
    ),
  },
  trend: {
    title: "The weight trend",
    body: (
      <>
        <p>Weight moves with water, salt and sleep. Each point on the line is the average of the last 7 days, so one odd morning does not matter.</p>
        <p>Dots are single weigh-ins. Every judgement in the app uses the line.</p>
      </>
    ),
  },
  verdict: {
    title: "On track or not",
    body: (
      <>
        <p>The slope of your 7-day trend over the last 14 to 21 days is compared with your plan. Within 0.1 kg a week or 35% of the plan, whichever is larger, counts as on track.</p>
        <p>It needs 5 weigh-ins across 14 days.</p>
      </>
    ),
  },
  corrected: {
    title: "Corrected maintenance",
    body: (
      <>
        <p className="num bg-raise p-3 rounded-lg">average daily intake − (weight change in kg per day × 7,700)</p>
        <p>It looks at 21 days, with at least 80% marked complete and a weigh-in at least once a week. Windows ending today, a week ago and two weeks ago are blended, so it moves slowly.</p>
        <p>Results far from the formula are ignored. Your target only changes if you accept it.</p>
      </>
    ),
  },
  accuracy: {
    title: "AI accuracy",
    body: <p>For each photo or text estimate, the AI's first total is compared with the total you saved. It only means something if you correct the numbers when they are off.</p>,
  },
  bmi: {
    title: "BMI",
    body: <p>Weight in kg divided by height in metres, squared. The cutoffs shown are the Indian guideline ones: overweight from 23, obese from 25. It says nothing about muscle.</p>,
  },
  run: {
    title: "Your run",
    body: (
      <>
        <p>Every day with food logged adds one. How much you ate never matters.</p>
        <p>Two missed days a week are rest days. They keep the run going and refill every Monday.</p>
      </>
    ),
  },
} satisfies Record<string, { title: string; body: ReactNode }>;

export function How({ about, label = "How is this calculated?" }: { about: keyof typeof TEXT; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="min-h-11 text-[14px] text-dim underline underline-offset-4 decoration-line bg-transparent border-0 p-0" onClick={() => setOpen(true)}>{label}</button>
      <Sheet open={open} title={TEXT[about].title} onClose={() => setOpen(false)}>
        <div className="grid gap-3 text-[16px] pb-3">{TEXT[about].body}</div>
      </Sheet>
    </>
  );
}
