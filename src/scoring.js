// Dicționar, litere și punctaj. Fără stare și fără rețea.
import dictionary from "../data/answers.seed.json" with { type: "json" };

export function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const sets = Object.fromEntries(
  Object.entries(dictionary).map(([cat, list]) => [cat, new Set(list.map(normalize))])
);

export function isCorrect(category, letter, value) {
  const v = normalize(value);
  return v.startsWith(letter.toLowerCase()) && Boolean(sets[category]?.has(v));
}

/** 20 = singurul corect, 10 = corect și unic, 5 = corect și comun, 0 = invalid sau gol. */
export function scoreRound({ letter, categories, answers }) {
  const ids = Object.keys(answers);
  const totals = Object.fromEntries(ids.map((id) => [id, 0]));
  const cells = {};
  for (const cat of categories) {
    const valid = {};
    for (const id of ids) {
      const value = answers[id][cat] || "";
      if (isCorrect(cat, letter, value)) valid[id] = normalize(value);
    }
    const all = Object.values(valid);
    cells[cat] = {};
    for (const id of ids) {
      const v = valid[id];
      const points = !v ? 0 : all.length === 1 ? 20 : all.filter((x) => x === v).length > 1 ? 5 : 10;
      cells[cat][id] = { value: answers[id][cat] || "", points };
      totals[id] += points;
    }
  }
  return { cells, totals };
}

/** Alege o literă nefolosită; când lista se termină, o ia de la capăt fără să repete ultima literă. */
export function pickLetter(letters, used) {
  let pool = [...letters].filter((l) => !used.includes(l));
  if (!pool.length) {
    pool = [...letters].filter((l) => l !== used.at(-1));
    used.length = 0;
  }
  const letter = pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
  used.push(letter);
  return letter;
}
