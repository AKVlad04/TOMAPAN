// Dicționarul văzut din panou: bază + modificări. Trece prin mii de rânduri, deci rulează în Guard, unde un apel are 30 s de CPU, nu 10 ms.
import { baseOf, keysOf } from "./validation.js";
import { toKey } from "./text.js";

const PAGE = 40;

/** Entitățile de bază ale unei categorii: { id, name, aliases, source }. O entitate din M2 apare la fiecare literă: aliasurile se adună. */
function* baseEntities(cat) {
  const seen = new Map();
  for (const [source, text] of baseOf(cat)) {
    for (const line of text.split("\n")) {
      if (!line) continue;
      const [name, id, ...aliases] = line.split("|"), known = seen.get(id);
      if (known) known.aliases = [...new Set([...known.aliases, ...aliases])];
      else seen.set(id, { id, name, aliases, source });
    }
  }
  yield* seen.values();
}

/** `rows`: modificările din D1 ale categoriei (id, name, aliases, enabled, source). */
function entities(cat, rows) {
  const own = new Map(rows.map((r) => [r.id, r]));
  return [...rows.map((r) => ({ ...r, changed: true })), ...[...baseEntities(cat)].filter((e) => !own.has(e.id)).map((e) => ({ ...e, enabled: 1 }))];
}

/** Caută în denumiri și aliasuri; fără text, toate. `off`: doar cele dezactivate. */
export function browse(cat, rows, { q = "", from = 0, off = false }) {
  const key = toKey(q), hits = entities(cat, rows).filter((e) => (!off || !e.enabled) && (!key || toKey(e.name).includes(key) || e.id.includes(key) || e.aliases.some((a) => toKey(a).includes(key))));
  // Potrivirea exactă și începutul de cuvânt vin primele, apoi alfabetic.
  const rank = (e) => (toKey(e.name) === key || e.id === key ? 0 : toKey(e.name).startsWith(key) ? 1 : 2);
  hits.sort((a, b) => (key ? rank(a) - rank(b) : 0) || a.name.localeCompare(b.name, "ro"));
  return { total: hits.length, words: hits.slice(from, from + PAGE), more: hits.length > from + PAGE };
}

/** Entitatea cu acest id, în starea de acum, sau null. */
export const find = (cat, rows, id) => entities(cat, rows).find((e) => e.id === id) ?? null;

/** Cine are deja una dintre formele astea, în afară de `except`: { form, name } sau null. */
export function clash(cat, rows, forms, except) {
  const wanted = new Map(forms.flatMap((f) => keysOf(cat, f).map((k) => [k, f])));
  for (const e of entities(cat, rows)) {
    if (e.id === except || !e.enabled) continue;
    for (const form of [e.name, ...e.aliases]) for (const k of keysOf(cat, form)) if (wanted.has(k)) return { form: wanted.get(k), name: e.name };
  }
  return null;
}

/** Câte entități de bază are fiecare categorie. */
export const sizes = (cats) => Object.fromEntries(cats.map((cat) => { let n = 0; for (const _ of baseEntities(cat)) n++; return [cat, n]; }));
