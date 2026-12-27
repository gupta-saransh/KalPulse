import { useEffect, useState } from "react";
import type { FoodDto } from "../../shared/api.js";
import { whole } from "../lib/format.js";
import { useFoods } from "../lib/queries.js";
import { FormError } from "./ui.js";

export function FoodPicker({ onPick, onManual }: { onPick: (food: FoodDto) => void; onManual?: (name: string) => void }) {
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 220);
    return () => clearTimeout(timer);
  }, [text]);
  const foods = useFoods(q);
  return (
    <div className="min-h-[46dvh]">
      <input className="input" type="search" enterKeyHint="search" aria-label="Search foods" placeholder="Search, for example poha" value={text} onChange={(e) => setText(e.target.value)} />
      <FormError error={foods.error} />
      <div className="rows mt-2">
        {onManual && text.trim() && (
          <button type="button" className="row text-lime-text font-semibold" onClick={() => onManual(text.trim())}><span className="clamp">Add "{text.trim()}" by hand</span></button>
        )}
        {(foods.data ?? []).map((f) => (
          <button type="button" key={f.id} className="row" onClick={() => onPick(f)}>
            <span className="flex-1 min-w-0"><span className="block font-semibold">{f.name}</span>
              <span className="block text-[14px] text-dim num">{f.defaultUnit === "100 g" ? "100 g" : `1 ${f.defaultUnit}, ${whole(f.gramsPerUnit)} g`}{f.isOwn ? ", yours" : ""}</span></span>
            <span className="sign num text-[23px]">{whole((f.kcalPer100g * f.gramsPerUnit) / 100)}</span>
          </button>
        ))}
      </div>
      {!foods.isPending && foods.data?.length === 0 && <p className="text-dim pt-4">{q ? "No match in the food list." : "Type a food to search the Indian food list and your own foods."}</p>}
    </div>
  );
}
