// Punctaj și litere. Fără stare și fără rețea.
import { check } from "./validation.js";

/**
 * 20 = singurul corect, 10 = corect și unic, 5 = corect și comun, 0 = invalid sau gol.
 * Două aliasuri ale aceleiași entități sunt același răspuns.
 */
export function scoreRound({ letter, categories, answers, accepted = {} }) {
  const ids = Object.keys(answers);
  const totals = Object.fromEntries(ids.map((id) => [id, 0]));
  const cells = {};
  for (const cat of categories) {
    const checked = Object.fromEntries(ids.map((id) => [id, check(cat, letter, answers[id][cat], accepted[cat])]));
    const isRight = ({ status }) => status === "valid" || status === "corrected";
    const all = Object.values(checked).filter(isRight);
    cells[cat] = {};
    for (const id of ids) {
      const c = checked[id];
      const points = !isRight(c) ? 0 : all.length === 1 ? 20 : all.filter((x) => x.id === c.id).length > 1 ? 5 : 10;
      cells[cat][id] = { value: answers[id][cat] || "", points, ...c };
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
