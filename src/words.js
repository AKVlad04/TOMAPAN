// Dicționarul administrat, din D1: cuvintele, aliasurile și categoriile schimbate din panou, peste cele din cod; și propunerile din partide.
import { LIBRARY } from "../public/shared/categories.js";
import { keysOf } from "./validation.js";

/** Unde ține camera dicționarul administrat. Fiind simbol, nu intră în starea ei salvată: are cheia lui în stocare. */
export const WORDS = Symbol("dicționarul administrat");

// ---------- citirea, cu memorie ----------

let cache = { version: null, categories: [], words: new Map() };

/** { version, categories, words: { categorie: rânduri } } pentru categoriile cerute. Cât versiunea e aceeași, citește un singur rând. */
export async function readWords(db, cats) {
  const { version } = await db.prepare("SELECT version FROM dictionary").first();
  if (cache.version !== version) {
    const { results } = await db.prepare("SELECT id, label, one, domain, kind, art, active FROM categories").all();
    cache = { version, categories: results.map((r) => ({ ...r })), words: new Map() };
  }
  const { categories, words } = cache, missing = cats.filter((c) => !words.has(c));
  if (missing.length) {
    const { results } = await db.prepare("SELECT cat, id, name, aliases, enabled FROM words WHERE cat IN (SELECT value FROM json_each(?))").bind(JSON.stringify(missing)).all();
    for (const c of missing) words.set(c, []);
    for (const { cat, ...row } of results) words.get(cat).push({ ...row, aliases: JSON.parse(row.aliases) });
  }
  return { version, categories, words: Object.fromEntries(cats.map((c) => [c, words.get(c)])) };
}

// ---------- folosirea ----------

const compiled = new WeakMap();
/** Rândurile unei categorii, în forma cerută de validation.js, sau nimic. */
export function extraOf(words, cat) {
  const rows = words?.words[cat];
  if (!rows?.length) return undefined;
  let extra = compiled.get(rows);
  if (!extra) {
    extra = { keys: new Map(), own: new Set(rows.map((r) => r.id)) };
    for (const { id, name, aliases, enabled } of rows) if (enabled) for (const form of [name, ...aliases]) for (const k of keysOf(cat, form)) extra.keys.set(k, { id, name });
    compiled.set(rows, extra);
  }
  return extra;
}

/** Toate categoriile de Maraton, cu modificările din panou; cele dezactivate au active = 0. */
export function libraryOf(words) {
  const own = new Map((words?.categories ?? []).map((c) => [c.id, c]));
  return [...LIBRARY.map((c) => own.get(c.id) ?? { ...c, active: 1 }), ...[...own.values()].filter((c) => !LIBRARY.some((x) => x.id === c.id))];
}
export const infoOf = (words, id) => words?.categories.find((c) => c.id === id) ?? LIBRARY.find((c) => c.id === id);

// ---------- propunerile ----------

const MOST = 5000; // câte propuneri necontestate pot aștepta: peste atât, intră doar cele votate

/** Se poate repeta oricând cu aceeași listă. O propunere: { category, id, name, voted, game, n, forms: [scrieri], alias: { id, name } dacă jucătorii l-au unit cu un răspuns din dicționar }. */
export async function saveProposals(db, list, now) {
  const uses = [], heads = new Map();
  for (const { category, id, name, voted = true, game = "vechi", n = 0, forms = [name], alias } of list) {
    const at = `${category} ${id}`, head = heads.get(at) ?? [category, id, name.toWellFormed(), 0, null, null];
    if (voted) head[3] = 1;
    if (alias) head.splice(4, 2, alias.id, alias.name);
    heads.set(at, head);
    const count = {};
    for (const f of forms) { const w = f.trim().toWellFormed(); count[w] = (count[w] ?? 0) + 1; }
    for (const [written, k] of Object.entries(count)) uses.push([category, id, game, n, written, k]);
  }
  const known = JSON.stringify([...heads.values()]);
  await db.batch([
    db.prepare(`INSERT INTO proposals (cat, key, name, voted, alias_of, alias_name, first_at, last_at)
      SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, ?2, ?2 FROM json_each(?1)
      WHERE value ->> 3 OR (SELECT COUNT(*) FROM proposals WHERE status = 'nou' AND voted = 0) < ${MOST}
      ON CONFLICT DO UPDATE SET voted = MAX(voted, excluded.voted), alias_of = COALESCE(excluded.alias_of, alias_of), alias_name = COALESCE(excluded.alias_name, alias_name), last_at = excluded.last_at`).bind(known, now),
    db.prepare(`INSERT OR IGNORE INTO proposal_uses (cat, key, game, n, written, uses)
      SELECT value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5 FROM json_each(?1)
      WHERE EXISTS (SELECT 1 FROM proposals WHERE cat = value ->> 0 AND key = value ->> 1)`).bind(JSON.stringify(uses)),
    db.prepare(`UPDATE proposals SET
      seen = (SELECT SUM(uses) FROM proposal_uses u WHERE u.cat = proposals.cat AND u.key = proposals.key),
      games = (SELECT COUNT(DISTINCT game) FROM proposal_uses u WHERE u.cat = proposals.cat AND u.key = proposals.key)
      WHERE (cat, key) IN (SELECT value ->> 0, value ->> 1 FROM json_each(?1))`).bind(known),
  ]);
}
