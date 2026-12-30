// Punctaj și litere. Fără stare și fără rețea.
import { MIND, entriesOf, isRight, rootOf } from "../public/shared/rules.js";
import { check, checkFree } from "./validation.js";
import { extraOf, infoOf } from "./words.js";

/** Punctele unui răspuns corect: `alone` = nimeni altcineva n-a avut unul, `same` = câți alții l-au mai dat. */
const POINTS = {
  classic: (alone, same) => (alone ? 20 : same ? 5 : 10),
  unic: (alone, same) => (same ? 0 : 10),
  maraton: (alone, same) => (same ? 5 : 10),
  telepatie: (alone, same) => same * MIND.points,
};
export const STREAK = { from: 3, points: 5 }; // Fulger: de la a treia categorie la rând, câte atâtea puncte în plus

/**
 * Pune punctele în celule și întoarce totalul fiecărui jucător. Un vot (`voted`) are prioritate față de dicționar.
 * Două aliasuri ale aceleiași entități sunt același răspuns; repetat de același jucător (`repeat`), nu mai contează.
 */
export function scoreCells(cells, mode = "classic") {
  const totals = {}, points = POINTS[mode] ?? POINTS.classic;
  for (const cat in cells) {
    const entries = entriesOf(cells, cat), authors = new Map(), seen = new Set(), right = new Set();
    for (const id of Object.keys(cells[cat])) totals[id] ??= 0;
    for (const [player, c] of entries) {
      const key = `${player} ${isRight(c)} ${c.id}`;
      if (c.id != null && seen.has(key)) c.repeat = true; else delete c.repeat;
      seen.add(key);
      if (!isRight(c)) continue;
      right.add(player);
      authors.set(rootOf(c), (authors.get(rootOf(c)) ?? new Set()).add(player));
    }
    for (const [player, c] of entries) {
      c.points = !isRight(c) || c.repeat ? 0 : points(right.size === 1, authors.get(rootOf(c)).size - 1);
      totals[player] += c.points;
    }
  }
  return totals;
}

/** Fulger: cine a fost primul cu un răspuns corect, a câta oară la rând (`streak`), și bonusul seriei, adăugat la `totals`. */
export function addStreaks({ cells, order }, totals) {
  let last = null, n = 0;
  for (const [cat, row] of Object.entries(cells)) {
    const first = order[cat].find((id) => isRight(row[id])) ?? null;
    n = first && first === last ? n + 1 : 1;
    last = first;
    for (const [id, c] of Object.entries(row)) {
      c.streak = id === first ? n : 0;
      c.bonus = c.streak >= STREAK.from ? STREAK.points : 0;
      totals[id] += c.bonus;
    }
  }
  return totals;
}

/**
 * Verdictele unei runde. `letters`: litera fiecărei categorii, dacă nu e una singură; fără nicio literă și cu liste de răspunsuri, la Maraton.
 * `words`: dicționarul administrat (words.js). Într-o categorie deschisă, necunoscutele trec provizoriu, până le contestă cineva.
 */
export function judge({ letter, letters, categories, answers, accepted = {} }, words) {
  const cell = (cat, value) => {
    if (letters || letter) return { value: value || "", ...check(cat, letters?.[cat] ?? letter, value, accepted[cat], extraOf(words, cat)) };
    const c = { value: value || "", ...checkFree(cat, value, accepted[cat], extraOf(words, cat)) };
    if (c.status === "unknown" && infoOf(words, cat)?.kind === "deschisa") c.provisional = true;
    return c;
  };
  return Object.fromEntries(categories.map((cat) => [cat, Object.fromEntries(
    Object.entries(answers).map(([player, a]) => [player, Array.isArray(a) ? a.map((v) => cell(cat, v)) : cell(cat, a[cat])]),
  )]));
}
export function scoreRound(round) {
  const cells = judge(round);
  return { cells, totals: scoreCells(cells, round.mode) };
}

/** Alege o literă (sau o categorie) nefolosită; când lista se termină, o ia de la capăt fără să repete ultima literă. */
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
