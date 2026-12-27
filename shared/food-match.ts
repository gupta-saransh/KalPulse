/** Common spellings of the same dish. Names only, never nutrition values. */
const SPELLINGS: Record<string, string> = {
  daal: "dal",
  dhal: "dal",
  chapatti: "chapati",
  chapathi: "chapati",
  idly: "idli",
  dosai: "dosa",
  panir: "paneer",
  curd: "dahi",
  sabji: "sabzi",
  subzi: "sabzi",
  parantha: "paratha",
  prantha: "paratha",
};

function singular(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

export function normaliseFoodName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map(singular)
    .map((w) => SPELLINGS[w] ?? w)
    .join(" ");
}

const sorted = (normal: string) => normal.split(" ").sort().join(" ");

export interface Matchable {
  id: string;
  name: string;
  aliases: string[];
  isOwn: boolean;
}

/**
 * Exact name or alias after tidying, then the same words in another order.
 * There is no loose matching: a wrong match is worse than a marked estimate.
 * A user's own food wins over a shared one.
 */
export function createFoodMatcher<T extends Matchable>(foods: T[]): (name: string) => T | null {
  const exact = new Map<string, T>();
  const anyOrder = new Map<string, T>();
  const ordered = [...foods].sort((a, b) => Number(b.isOwn) - Number(a.isOwn));
  for (const pick of [(f: T) => [f.name], (f: T) => f.aliases]) {
    for (const food of ordered) {
      for (const label of pick(food)) {
        const key = normaliseFoodName(label);
        if (!key) continue;
        if (!exact.has(key)) exact.set(key, food);
        if (!anyOrder.has(sorted(key))) anyOrder.set(sorted(key), food);
      }
    }
  }
  return (name) => {
    const key = normaliseFoodName(name);
    if (!key) return null;
    return exact.get(key) ?? anyOrder.get(sorted(key)) ?? null;
  };
}
