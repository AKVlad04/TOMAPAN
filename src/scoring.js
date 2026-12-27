// Punctaj și litere. Fără stare și fără rețea.
import { check } from "./validation.js";

const isRight = ({ status, voted }) => voted ?? (status === "valid" || status === "corrected");

/**
 * Pune punctele în celule și întoarce totalul fiecărui jucător. Un vot (`voted`) are prioritate față de dicționar.
 * 20 = singurul corect, 10 = corect și unic, 5 = corect și comun, 0 = invalid sau gol.
 * Două aliasuri ale aceleiași entități sunt același răspuns.
 */
export function scoreCells(cells) {
  const totals = {};
  for (const row of Object.values(cells)) {
    const all = Object.values(row).filter(isRight);
    for (const [player, c] of Object.entries(row)) {
      c.points = !isRight(c) ? 0 : all.length === 1 ? 20 : all.filter((x) => x.id === c.id).length > 1 ? 5 : 10;
      totals[player] = (totals[player] ?? 0) + c.points;
    }
  }
  return totals;
}

export function scoreRound({ letter, categories, answers, accepted = {} }) {
  const cells = Object.fromEntries(categories.map((cat) => [cat, Object.fromEntries(
    Object.entries(answers).map(([player, a]) => [player, { value: a[cat] || "", ...check(cat, letter, a[cat], accepted[cat]) }])
  )]));
  return { cells, totals: scoreCells(cells) };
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
