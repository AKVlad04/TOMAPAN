// Provocările de la Ghicește, din data/ghiceste.json (scris de scripts/ghiceste.mjs). Rămân pe server: telefoanele primesc doar indiciile arătate.
import list from "../data/ghiceste.json" with { type: "json" };
import { normalize, toKey } from "./text.js";
import { correct, isKnown, short, withoutArticle } from "./validation.js";

/** Domeniile, cu obiectul 3D al fiecăruia. */
export const FIELDS = {
  geografie: { label: "Geografie", art: "glob" }, personalitati: { label: "Personalități și sportivi", art: "stea" }, filme: { label: "Filme și seriale", art: "clacheta" }, muzica: { label: "Muzică", art: "nota" },
  natura: { label: "Animale și natură", art: "laba" }, obiecte: { label: "Obiecte", art: "umbrela" }, mancare: { label: "Mâncare", art: "oala" }, gaming: { label: "Gaming", art: "gamepad" },
  branduri: { label: "Branduri și mașini", art: "masina" }, cultura: { label: "Cultură generală", art: "intrebare" },
};

/** Cuvintele din față care nu spun nimic: „trupa Queen”, „planeta Marte”. */
const GENERIC = /^(orasul|municipiul|statul|tara|insula|muntele|muntii|raul|fluviul|lacul|marea|oceanul|desertul|planeta|filmul|serialul|trupa|formatia|cantaretul|cantareata|jocul|instrumentul|masina|marca|compania|firma|regele|regina|imparatul|zeul|personajul) (?=..)/;
/** Cheile sub care se recunoaște o formă scrisă: cu sau fără articol. */
export function keysOf(written) {
  const text = short(normalize(written));
  return [...new Set([toKey(written), toKey(text), ...withoutArticle("", text)])].filter((k) => k.length > 1);
}

/** id → { id, name, also, field, cat, level, src, clues } */
export const RIDDLES = new Map(list.map((r) => [toKey(r.name), { id: toKey(r.name), ...r }]));
const OWN = new Map([...RIDDLES.values()].map((r) => [r, new Set([r.name, ...r.also].flatMap(keysOf))]));
const KEYS = new Map([...OWN].flatMap(([r, keys]) => [...keys].map((k) => [k, r])));

/** „valid”, „corrected” (o greșeală mică; „Irlanda” nu e „Islanda” scrisă greșit, ci alt răspuns) sau null. */
export function verdict(riddle, value) {
  const text = normalize(value), typed = [...new Set([text, text.replace(GENERIC, "")].flatMap(keysOf))], own = OWN.get(riddle);
  if (typed.some((k) => own.has(k))) return "valid"; // „Tesla” e și inventatorul, și marca
  if (typed.some((k) => KEYS.has(k))) return null;
  const index = { get: (k) => (own.has(k) ? riddle : KEYS.get(k)) };
  return typed.some((k) => correct(index, k) === riddle) && !typed.some(isKnown) ? "corrected" : null;
}
