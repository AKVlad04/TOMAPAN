// Panoul de administrare, peste D1. Aici se ajunge doar din accounts.js, după ce sesiunea a fost comparată cu ADMIN_ID, la fiecare cerere.
import { DOMAINS } from "../public/shared/categories.js";
import { GAMES } from "../public/shared/games.js";
import { MAX_ANSWER } from "../public/shared/rules.js";
import { toKey } from "./text.js";
import { keysOf } from "./validation.js";
import { libraryOf, readWords, saveProposals } from "./words.js";

const PAGE = 30, DAY = 24 * 3600_000;
const TEMP_MS = DAY; // cât ține o parolă temporară
const KINDS = ["inchisa", "extinsa", "deschisa"];
const MAX_ALIASES = 60, MAX_ITEMS = 50;

export class Refusal extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (message) => new Refusal(400, message);

// ---------- modificări, cu istoric ----------

/** Ce se poate schimba și anula. La propuneri și raportări se schimbă doar starea. */
const TABLES = {
  words: { key: ["cat", "id"], cols: ["cat", "id", "name", "aliases", "enabled", "source", "updated_at"] },
  categories: { key: ["id"], cols: ["id", "label", "one", "domain", "kind", "art", "active", "updated_at"] },
  proposals: { key: ["cat", "key"], cols: ["status"], partial: true },
  answer_reports: { key: ["cat", "key", "written", "reporter"], cols: ["status"], partial: true },
};
const where = (t) => TABLES[t].key.map((k) => `${k} = ?`).join(" AND ");

function write(db, { t, key, after }) {
  const { cols, partial } = TABLES[t], ids = TABLES[t].key.map((k) => key[k]);
  if (!after) return db.prepare(`DELETE FROM ${t} WHERE ${where(t)}`).bind(...ids);
  if (partial) return db.prepare(`UPDATE ${t} SET status = ? WHERE ${where(t)}`).bind(after.status, ...ids);
  return db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).bind(...cols.map((c) => after[c]));
}
const rowOf = async (db, t, key) => {
  const row = await db.prepare(`SELECT ${TABLES[t].cols.join(", ")} FROM ${t} WHERE ${where(t)}`).bind(...TABLES[t].key.map((k) => key[k])).first();
  return row ? { ...row } : null;
};

/** Scrie totul odată: modificările, istoricul și versiunea dicționarului, ca toate camerele să recitească. */
async function commit(db, admin, action, what, changes, more = []) {
  const now = Date.now();
  await db.batch([
    ...changes.map((c) => write(db, c)),
    ...(changes.some((c) => ["words", "categories"].includes(c.t)) ? [db.prepare("UPDATE dictionary SET version = version + 1")] : []),
    db.prepare("INSERT INTO admin_log (at, admin, action, what, changes) VALUES (?, ?, ?, ?, ?)").bind(now, admin, action, what, JSON.stringify(changes)),
    ...more,
  ]);
}

// ---------- cuvinte ----------

const rowsOf = async (db, cat) => (await db.prepare("SELECT id, name, aliases, enabled, source FROM words WHERE cat = ?").bind(cat).all()).results.map((r) => ({ ...r, aliases: JSON.parse(r.aliases) }));
const heavy = (env) => env.GUARD.getByName("dictionar");
const form = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function categoryOf(db, id) {
  const c = libraryOf(await readWords(db, [])).find((x) => x.id === id);
  if (!c) throw bad("Categoria nu există.");
  return c;
}

/** Modificarea care duce entitatea `id` (sau una nouă) la starea cerută; refuză o formă care e deja a altui răspuns. */
async function wordChange(env, cat, { id, name, aliases, enabled = 1 }, source) {
  const db = env.DB, rows = await rowsOf(db, cat), old = id ? await heavy(env).findWord(cat, rows, id) : null;
  if (id && !old) throw new Refusal(404, "Răspunsul nu mai există în dicționar.");
  name = form(name ?? old?.name);
  const key = keysOf(cat, name).at(-1);
  if (!key || name.length > MAX_ANSWER) throw bad(`Denumirea are între 2 și ${MAX_ANSWER} de caractere.`);
  // La redenumire, forma veche rămâne alias: partidele și jucătorii o știu.
  const list = [...(aliases ?? old?.aliases ?? []), ...(old && toKey(old.name) !== toKey(name) ? [old.name] : [])].map(form), seen = new Set(keysOf(cat, name));
  const kept = list.filter((a) => a.length <= MAX_ANSWER && keysOf(cat, a).some((k) => !seen.has(k)) && keysOf(cat, a).forEach((k) => seen.add(k)) === undefined);
  if (kept.length > MAX_ALIASES) throw bad(`Cel mult ${MAX_ALIASES} de aliasuri.`);
  if (enabled) {
    const taken = await heavy(env).clashWord(cat, rows, [name, ...kept], id ?? null);
    if (taken) throw new Refusal(409, `„${taken.form}” există deja, la „${taken.name}”.`);
  }
  const at = id ?? key;
  if (!id && rows.some((r) => r.id === at)) throw new Refusal(409, `„${name}” există deja, dezactivat. Reactivează-l.`);
  const k = { cat, id: at };
  return { t: "words", key: k, before: await rowOf(db, "words", k), after: { ...k, name, aliases: JSON.stringify(kept), enabled: Number(Boolean(enabled)), source: old?.source ?? source, updated_at: Date.now() } };
}

const items = (list) => {
  if (!Array.isArray(list) || !list.length || list.length > MAX_ITEMS || !list.every((x) => x && typeof x === "object")) throw bad("Date invalide.");
  return list;
};
const status = async (db, t, key, to) => {
  const before = await rowOf(db, t, key);
  if (!before) throw new Refusal(404, "Elementul nu mai există.");
  return { t, key, before, after: { status: to } };
};
const from = (url) => Math.max(0, Number(url.searchParams.get("from")) || 0);
const page = (rows) => ({ list: rows.slice(0, PAGE), more: rows.length > PAGE });
/** Text căutat cu LIKE, luat ad litteram. */
const like = (s) => `%${s.replace(/[\\%_]/g, "\\$&")}%`;

/** Propunerile strânse înainte de M8.2 stau în stocarea lor veche: se mută o singură dată în D1. */
async function importOld(env) {
  const store = env.PROPOSALS.getByName("all"), old = await store.list();
  if (!old.length) return;
  for (let i = 0; i < old.length; i += 100) await saveProposals(env.DB, old.slice(i, i + 100).map(({ category, id, name }) => ({ category, id, name, game: "inainte-de-m8.2" })), Date.now());
  await store.clear();
}

const temporary = () => {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789", bytes = crypto.getRandomValues(new Uint8Array(12)); // 31 de semne, ușor de dictat
  return [...bytes].map((b, i) => (i && i % 4 === 0 ? "-" : "") + chars[b % chars.length]).join("");
};

export const adminActions = {
  // ---------- A. propuneri ----------

  async "GET /api/account/admin/proposals"({ env, url }) {
    await importOld(env);
    const p = url.searchParams, q = form(p.get("q")), sort = p.get("sort") === "noi" ? "p.last_at DESC" : "p.voted DESC, p.games DESC, p.seen DESC, p.last_at DESC";
    const days = Number(p.get("days")) || 0, state = ["nou", "aprobat", "respins"].includes(p.get("status")) ? p.get("status") : "nou";
    const { results } = await env.DB.prepare(`SELECT p.*, (SELECT json_group_array(written) FROM (SELECT DISTINCT written FROM proposal_uses u WHERE u.cat = p.cat AND u.key = p.key LIMIT 8)) AS forms
      FROM proposals p WHERE p.status = ?1 AND (?2 = '' OR p.cat = ?2) AND p.last_at >= ?3 AND p.games >= ?4 AND (?5 = '' OR p.name LIKE ?6 ESCAPE '\\' OR p.key LIKE ?7 ESCAPE '\\')
      ORDER BY ${sort} LIMIT ${PAGE + 1} OFFSET ?8`).bind(state, p.get("cat") ?? "", days ? Date.now() - days * DAY : 0, Number(p.get("min")) || 0, q, like(q), like(toKey(q)), from(url)).all();
    const { list, more } = page(results);
    return { list: list.map((r) => ({ ...r, forms: JSON.parse(r.forms) })), more };
  },

  /** { act: „aproba” | „respinge”, items: [{ cat, key, name? }], into? }: `name` = forma corectată, `into` = id-ul entității căreia îi devine alias. */
  async "POST /api/account/admin/proposals"({ body, env, session }) {
    const db = env.DB, changes = [], names = [], skipped = [];
    for (const { cat, key, name } of items(body.items)) {
      const k = { cat: String(cat), key: String(key) }, row = await db.prepare("SELECT name, status FROM proposals WHERE cat = ? AND key = ?").bind(k.cat, k.key).first();
      if (!row || row.status !== "nou") continue; // rezolvată între timp
      if (body.act === "respinge") { changes.push(await status(db, "proposals", k, "respins")); names.push(row.name); continue; }
      if (body.act !== "aproba") throw bad("Date invalide.");
      await categoryOf(db, k.cat);
      try {
        const old = body.into && (await heavy(env).findWord(k.cat, await rowsOf(db, k.cat), String(body.into)));
        if (body.into && !old) throw new Refusal(404, "Răspunsul ales nu mai există.");
        const word = old ? await wordChange(env, k.cat, { id: old.id, aliases: [...old.aliases, row.name] }) : await wordChange(env, k.cat, { name: form(name) || row.name, aliases: [row.name] }, "propunere");
        if (changes.some((c) => c.t === "words" && c.key.cat === word.key.cat && c.key.id === word.key.id)) throw new Refusal(409, `„${word.after.name}” e de două ori în selecție.`);
        changes.push(word, await status(db, "proposals", k, "aprobat"));
        names.push(old ? `${row.name} → ${old.name}` : word.after.name);
      } catch (e) {
        // La mai multe deodată, una care nu se poate nu le oprește pe celelalte.
        if (!(e instanceof Refusal) || body.items.length === 1) throw e;
        skipped.push(`${row.name}: ${e.message}`);
      }
    }
    if (changes.length) await commit(db, session.id, body.act === "respinge" ? "Propunere respinsă" : body.into ? "Alias aprobat" : "Propunere aprobată", names.join(", ").slice(0, 300), changes);
    return { done: names.length, skipped };
  },

  // ---------- B. raportări ----------

  async "GET /api/account/admin/reports"({ env, url }) {
    const p = url.searchParams, state = ["nou", "rezolvat", "ignorat"].includes(p.get("status")) ? p.get("status") : "nou";
    const { results } = await env.DB.prepare(`SELECT r.*, u.username FROM answer_reports r LEFT JOIN users u ON u.id = r.reporter
      WHERE r.status = ?1 AND (?2 = '' OR r.cat = ?2) ORDER BY r.created_at DESC LIMIT ${PAGE + 1} OFFSET ?3`).bind(state, p.get("cat") ?? "", from(url)).all();
    const { list, more } = page(results);
    return { list: list.map((r) => ({ ...r, guest: r.reporter.startsWith("guest:") })), more };
  },

  /** { act: „rezolvat” | „ignorat” | „dezactiveaza”, item: { cat, key, written, reporter } } */
  async "POST /api/account/admin/reports"({ body, env, session }) {
    const { cat, key, written, reporter } = body.item ?? {}, k = { cat: String(cat), key: String(key), written: String(written), reporter: String(reporter) };
    if (!["rezolvat", "ignorat", "dezactiveaza"].includes(body.act)) throw bad("Date invalide.");
    const changes = [await status(env.DB, "answer_reports", k, body.act === "ignorat" ? "ignorat" : "rezolvat")];
    if (body.act === "dezactiveaza") changes.push(await wordChange(env, k.cat, { id: k.key, enabled: 0 }));
    await commit(env.DB, session.id, { rezolvat: "Raportare rezolvată", ignorat: "Raportare ignorată", dezactiveaza: "Răspuns dezactivat" }[body.act], `${changes[1]?.after.name ?? k.written} (${k.cat})`, changes);
    return {};
  },

  // ---------- C. dicționar ----------

  async "GET /api/account/admin/words"({ env, url }) {
    const p = url.searchParams, cat = p.get("cat") ?? "";
    await categoryOf(env.DB, cat);
    return heavy(env).browseWords(cat, await rowsOf(env.DB, cat), { q: form(p.get("q")).slice(0, MAX_ANSWER), from: from(url), off: p.get("off") === "1" });
  },

  /** { cat, id?, name?, aliases?, enabled? }; fără id, un răspuns nou. */
  async "POST /api/account/admin/words"({ body, env, session }) {
    const cat = String(body.cat), { aliases } = body;
    if (aliases !== undefined && !(Array.isArray(aliases) && aliases.length <= MAX_ALIASES)) throw bad(`Cel mult ${MAX_ALIASES} de aliasuri.`);
    await categoryOf(env.DB, cat);
    const change = await wordChange(env, cat, { id: body.id && String(body.id), name: body.name, aliases, enabled: body.enabled ?? 1 }, "manual"), { name, enabled } = change.after;
    await commit(env.DB, session.id, !body.id ? "Răspuns adăugat" : !enabled ? "Răspuns dezactivat" : change.before?.enabled === 0 ? "Răspuns reactivat" : "Răspuns modificat", `${name} (${cat})`, [change]);
    return { id: change.key.id };
  },

  // ---------- D. categorii ----------

  async "GET /api/account/admin/categories"({ env }) {
    const all = libraryOf(await readWords(env.DB, [])), base = await heavy(env).sizesOf(all.map((c) => c.id));
    const { results } = await env.DB.prepare("SELECT cat, SUM(source IN ('manual', 'propunere') AND enabled) - SUM(source NOT IN ('manual', 'propunere') AND NOT enabled) AS n FROM words GROUP BY cat").all();
    return { categories: all.map((c) => ({ ...c, words: base[c.id] + (results.find((r) => r.cat === c.id)?.n ?? 0) })) };
  },

  async "POST /api/account/admin/categories"({ body, env, session }) {
    const all = libraryOf(await readWords(env.DB, [])), old = body.id && all.find((c) => c.id === body.id);
    if (body.id && !old) throw bad("Categoria nu există.");
    const next = { ...old, ...Object.fromEntries(["label", "one", "domain", "kind", "art", "active"].filter((k) => body[k] !== undefined).map((k) => [k, body[k]])) };
    next.label = form(next.label);
    next.one = form(next.one) || "Răspuns";
    next.active = Number(Boolean(next.active));
    next.art = /^[a-z-]{2,20}$/.test(next.art ?? "") ? next.art : "stea";
    if (next.label.length < 2 || next.label.length > 40 || next.one.length > 30) throw bad("Denumirea are între 2 și 40 de caractere.");
    if (!Object.hasOwn(DOMAINS, next.domain) || !KINDS.includes(next.kind)) throw bad("Alege domeniul și tipul de validare.");
    if (all.some((c) => c.id !== old?.id && toKey(c.label) === toKey(next.label))) throw new Refusal(409, "Există deja o categorie cu numele ăsta.");
    next.id = old?.id ?? toKey(next.label).slice(0, 40);
    if (!old && (!next.id || all.some((c) => c.id === next.id))) throw new Refusal(409, "Există deja o categorie cu numele ăsta.");
    if (!next.active && all.filter((c) => c.active && c.id !== next.id).length < 10) throw bad("Trebuie să rămână active cel puțin zece categorii.");
    const key = { id: next.id };
    await commit(env.DB, session.id, !old ? "Categorie adăugată" : old.active && !next.active ? "Categorie dezactivată" : !old.active && next.active ? "Categorie activată" : "Categorie modificată", next.label,
      [{ t: "categories", key, before: await rowOf(env.DB, "categories", key), after: { ...next, updated_at: Date.now() } }]);
    return { id: next.id };
  },

  // ---------- E. conturi ----------

  async "GET /api/account/admin/users"({ env, url }) {
    const q = form(url.searchParams.get("q")).replace(/^@/, "");
    const { results } = await env.DB.prepare(`SELECT u.id, u.username, u.name, u.char, u.created_at, u.suspended_at, u.temp_until,
        COUNT(p.game_id) AS games, SUM(p.outcome = 'win') AS wins, MAX(g.ended_at) AS last_at
      FROM users u LEFT JOIN game_players p ON p.user_id = u.id LEFT JOIN games g ON g.id = p.game_id
      WHERE ?1 = '' OR u.username LIKE ?2 ESCAPE '\\' OR u.name LIKE ?2 ESCAPE '\\'
      GROUP BY u.id ORDER BY COALESCE(MAX(g.ended_at), u.created_at) DESC LIMIT ${PAGE + 1} OFFSET ?3`).bind(q, like(q), from(url)).all();
    return page(results);
  },

  /** { act: „suspenda” | „reactiveaza” | „parola” }. Parola temporară se arată o singură dată și nu intră în istoric. */
  async "POST /api/account/admin/users/:id"({ body, env, url, session }) {
    const db = env.DB, id = url.pathname.split("/").at(-1), user = await db.prepare("SELECT id, username FROM users WHERE id = ?").bind(id).first(), now = Date.now();
    if (!user) throw new Refusal(404, "Contul nu există.");
    if (id === session.id) throw bad("Pe contul tău, folosește setările obișnuite.");
    const close = db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id), log = (action, ...more) => commit(db, session.id, action, `@${user.username}`, [], more);
    let answer = {};
    if (body.act === "reactiveaza") await log("Cont reactivat", db.prepare("UPDATE users SET suspended_at = NULL WHERE id = ?").bind(id));
    else if (body.act === "suspenda") await log("Cont suspendat", db.prepare("UPDATE users SET suspended_at = ? WHERE id = ?").bind(now, id), close);
    else if (body.act === "parola") {
      const password = temporary(), until = now + TEMP_MS, hash = await env.GUARD.getByName(`user:${user.username.toLowerCase()}`).hash(password);
      await log("Parolă temporară", db.prepare("UPDATE credentials SET password = ?, updated_at = ? WHERE user_id = ?").bind(hash, now, id), db.prepare("UPDATE users SET temp_until = ? WHERE id = ?").bind(until, id), close);
      answer = { password, until };
    } else throw bad("Date invalide.");
    if (body.act !== "reactiveaza") await env.SOCIAL.getByName("all").drop(id).catch((e) => console.error("Conexiunile contului nu au fost închise:", e));
    return answer;
  },

  // ---------- F. statistici ----------

  async "GET /api/account/admin/stats"({ env, url }) {
    const days = [7, 30, 90].includes(Number(url.searchParams.get("days"))) ? Number(url.searchParams.get("days")) : 30, since = Date.now() - days * DAY;
    const all = await env.DB.batch([
      "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM users WHERE created_at >= ?1) AS fresh, (SELECT COUNT(*) FROM games) AS games, (SELECT COALESCE(SUM(rounds), 0) FROM games) AS rounds, (SELECT COUNT(DISTINCT user_id) FROM game_players p JOIN games g ON g.id = p.game_id WHERE g.ended_at >= ?1) AS players, (SELECT COUNT(*) FROM proposals WHERE status = 'nou') AS proposals, (SELECT COUNT(*) FROM answer_reports WHERE status = 'nou') AS reports",
      "SELECT strftime('%Y-%m-%d', ended_at / 1000, 'unixepoch') AS day, COUNT(*) AS games, SUM(rounds) AS rounds FROM games WHERE ended_at >= ?1 GROUP BY day ORDER BY day",
      "SELECT mode, COUNT(*) AS games, SUM(rounds) AS rounds FROM games WHERE ended_at >= ?1 GROUP BY mode ORDER BY games DESC",
      "SELECT a.cat, COUNT(DISTINCT a.game_id || a.n) AS rounds, COUNT(*) AS answers FROM games g JOIN game_answers a ON a.game_id = g.id WHERE g.ended_at >= ?1 AND g.mode = 'maraton' GROUP BY a.cat ORDER BY rounds DESC, answers DESC LIMIT 10",
      "SELECT a.cat, MAX(a.name) AS name, COUNT(*) AS uses FROM games g JOIN game_answers a ON a.game_id = g.id WHERE g.ended_at >= ?1 AND a.name IS NOT NULL GROUP BY a.cat, a.key ORDER BY uses DESC LIMIT 10",
      "SELECT a.cat, MIN(a.value) AS name, COUNT(*) AS uses FROM games g JOIN game_answers a ON a.game_id = g.id WHERE g.ended_at >= ?1 AND a.status IN ('unknown', 'provisional') GROUP BY a.cat, a.key ORDER BY uses DESC LIMIT 10",
    ].map((sql) => env.DB.prepare(sql).bind(since)));
    const [[totals], active, modes, categories, frequent, unknown] = all.map((r) => r.results);
    return { days, totals, active, modes: modes.map((m) => ({ ...m, name: GAMES[m.mode]?.name ?? m.mode })), categories, frequent, unknown };
  },

  // ---------- G. istoric ----------

  async "GET /api/account/admin/log"({ env, url }) {
    const { results } = await env.DB.prepare(`SELECT n, at, action, what, changes, undone_at FROM admin_log ORDER BY n DESC LIMIT ${PAGE + 1} OFFSET ?`).bind(from(url)).all();
    const { list, more } = page(results);
    return { list: list.map((r) => ({ ...r, changes: JSON.parse(r.changes) })), more };
  },

  /** Anularea merge doar dacă nimic din ce s-a schimbat atunci nu s-a mai schimbat de atunci. */
  async "POST /api/account/admin/undo"({ body, env, session }) {
    const row = await env.DB.prepare("SELECT * FROM admin_log WHERE n = ?").bind(Number(body.n) || 0).first(), changes = JSON.parse(row?.changes ?? "[]");
    if (!changes.length || row.undone_at) throw bad("Acțiunea nu se poate anula.");
    for (const { t, key, after } of changes) {
      if (JSON.stringify(await rowOf(env.DB, t, key)) !== JSON.stringify(after && Object.fromEntries(TABLES[t].cols.map((c) => [c, after[c]])))) throw new Refusal(409, "S-a mai schimbat ceva de atunci. Modifică direct din dicționar.");
    }
    await commit(env.DB, session.id, "Anulare", `${row.action}: ${row.what}`.slice(0, 300), changes.map(({ t, key, before, after }) => ({ t, key, before: after, after: before })),
      [env.DB.prepare("UPDATE admin_log SET undone_at = ? WHERE n = ?").bind(Date.now(), row.n)]);
    return {};
  },
};
