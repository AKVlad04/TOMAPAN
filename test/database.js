import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** Migrările reale peste SQLite, cu partea din API-ul D1 folosită de joc. */
export function database(...users) {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  for (const id of users) db.prepare("INSERT INTO users (id, username, name, char, created_at) VALUES (?, ?, ?, 0, 0)").run(id, id, id);
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
    all: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  const batch = async (list) => {
    db.exec("BEGIN");
    try {
      const out = [];
      for (const s of list) out.push(await s.all());
      db.exec("COMMIT");
      return out;
    } catch (e) { db.exec("ROLLBACK"); throw e; }
  };
  return { prepare, batch, rows: (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n };
}
