import { useId, useMemo } from "react";

const W = 354;
const H = 92;
const BASE = 60;

interface Props {
  /** Calories of each meal, in the order they were eaten. */
  meals: number[];
  target: number;
  /** Plays the surge once after a meal is saved. */
  surge?: boolean;
}

/**
 * The sign. A tube as long as the day's target, lit as far as the day has got.
 * Every meal leaves one beat, and a bigger meal leaves a taller one.
 */
export function NeonTube({ meals, target, surge = false }: Props) {
  const id = useId();
  const total = meals.reduce((a, b) => a + b, 0);
  const scale = Math.max(target, total, 1);
  const tip = (total / scale) * W;
  const mark = (target / scale) * W;
  const over = total > target;

  const path = useMemo(() => {
    let d = `M0 ${BASE}`;
    let sum = 0;
    let last = 0;
    for (const kcal of meals) {
      const x = ((sum + kcal / 2) / scale) * W;
      sum += kcal;
      if (kcal < 15) continue;
      const height = Math.min(46, 12 + (kcal / Math.max(target, 1)) * 95);
      const half = Math.min(13, Math.max(6, ((kcal / scale) * W) / 2));
      const from = Math.max(x - half, last);
      const step = (x + half - from) / 5;
      d += ` L${from.toFixed(1)} ${BASE} l${step.toFixed(1)} ${(-height * 0.16).toFixed(1)} l${step.toFixed(1)} ${(height * 0.28).toFixed(1)}`;
      d += ` l${step.toFixed(1)} ${(-height * 1.12).toFixed(1)} l${step.toFixed(1)} ${(height * 1.32).toFixed(1)} L${(x + half).toFixed(1)} ${BASE}`;
      last = x + half;
    }
    return `${d} L${W} ${BASE}`;
  }, [meals, scale, target]);

  const lit = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox={`-8 0 ${W + 16} ${H}`} className="block w-full overflow-visible" role="img"
      aria-label={`${Math.round(total)} of ${target} kilocalories logged in ${meals.length} meals`}>
      <defs>
        <filter id={`${id}glow`} x="-20%" y="-80%" width="140%" height="260%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <clipPath id={`${id}lit`}>
          <rect className="tube-lit" x="-20" y="-60" height="240" width={Math.min(tip, mark) + 20} />
        </clipPath>
        <clipPath id={`${id}over`}>
          <rect x={mark} y="-60" height="240" width={Math.max(0, tip - mark) + 12} />
        </clipPath>
      </defs>

      <path d={path} {...lit} stroke="var(--tube-off)" strokeWidth="5" />
      {total > 0 && (
        <g filter={`url(#${id}glow)`} opacity="0.65">
          <path d={path} {...lit} stroke="var(--neon)" strokeWidth="9" clipPath={`url(#${id}lit)`} />
        </g>
      )}
      {total > 0 && (
        <g clipPath={`url(#${id}lit)`}>
          <path d={path} {...lit} stroke="var(--neon)" strokeWidth="5" />
          <path d={path} {...lit} stroke="#fbffe6" strokeWidth="1.6" opacity="0.9" />
        </g>
      )}
      {total > 0 && !over && <circle cx={tip} cy={BASE} r="4.5" fill="#fbffe6" />}
      {over && (
        <>
          <path d={path} {...lit} stroke="var(--over)" strokeWidth="5" clipPath={`url(#${id}over)`} />
          <path d={`M${mark} ${BASE - 16}V${BASE + 16}`} stroke="var(--board-ink)" strokeWidth="2" />
        </>
      )}
      {surge && total > 0 && (
        <>
          <g clipPath={`url(#${id}lit)`}>
            <path d={path} pathLength={1} className="surge" {...lit} stroke="#fff" strokeWidth="8" />
          </g>
          <g transform={`translate(${Math.min(tip, W)} ${BASE})`}>
            {Array.from({ length: 16 }, (_, i) => (
              <line key={i} x1="0" y1="0" x2={i % 2 ? 13 : 8} y2="0" className="spark" strokeLinecap="round"
                stroke={i % 5 === 0 ? "var(--hot)" : i % 7 === 0 ? "var(--cool)" : "var(--neon)"} strokeWidth="3"
                style={{ transformOrigin: "0 0", transformBox: "view-box", ["--a" as string]: `${i * 22.5 + 6}deg`, ["--d" as string]: `${i % 2 ? 58 : 38}px` }} />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}
