// Raportările răspunsurilor din dicționar, în D1. Jocul nu le citește niciodată.
import { digest } from "./accounts.js";
import { toKey } from "./text.js";

/** `report` vine din reportOf (game.js). Întoarce „saved” sau „known”, dacă același jucător l-a raportat deja. */
export async function saveReport(db, { cat, letter, reason, note, cell, player }, now) {
  const reporter = player.user ?? `guest:${await digest(player.token)}`;
  const row = await db.prepare(`INSERT INTO answer_reports (cat, key, written, reporter, reason, note, letter, value, name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING 1 AS saved`)
    .bind(cat, cell.id, toKey(cell.value), reporter, reason, note?.toWellFormed() ?? null, letter, cell.value.trim().toWellFormed(), cell.name, now).first();
  return row ? "saved" : "known";
}
