import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { command, conclude, createRoom, join, leave, publicState, tick } from "../src/game.js";
import { saveGame } from "../src/history.js";
import { readGame, readGames, readStats } from "../src/stats.js";

/** Migrările reale peste SQLite, cu partea din API-ul D1 folosită de joc. */
function database(...users) {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  for (const id of users) db.prepare("INSERT INTO users (id, username, name, char, created_at) VALUES (?, ?, ?, 0, 0)").run(id, id, id);
  const prepare = (sql, args = []) => ({
    bind: (...a) => prepare(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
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

const token = (n) => String(n).padStart(20, "x");
function open(rounds, ...users) {
  const room = createRoom("ABCDEF", 0);
  users.forEach((u, i) => join(room, token(i), `J${i + 1}`, 0, undefined, u));
  command(room, "p1", { t: "settings", seq: 0, settings: { rounds } }, 0);
  return room;
}
let now = 1000;
/** O rundă la litera A; `answers`: jucător → { categorie: răspuns }, scrise la 1 s unul după altul. Se oprește după prezentare. */
function round(room, answers, stop) {
  if (room.phase === "lobby") command(room, "p1", { t: "start", seq: room.seq }, now += 1000);
  tick(room, now += 5000);
  room.letter = "A";
  now = room.startedAt;
  for (const [id, a] of Object.entries(answers)) command(room, id, { t: "answers", seq: room.seq, answers: a }, now += 1000);
  if (stop) command(room, stop, { t: "stop", seq: room.seq, answers: answers[stop] }, now = room.startedAt + 58_000);
  for (let i = 0; i < 3 && room.phase !== "results"; i++) tick(room, now = Math.max(now, room.deadline));
  while (room.reveal) command(room, room.host, { t: "next", seq: room.seq, i: room.reveal.i }, now += 100_000);
}
const contest = (room, by, cat, of, votes) => {
  command(room, by, { t: "contest", seq: room.seq, cat, id: room.results.cells[cat][of].id }, now += 10);
  for (const [id, accept] of Object.entries(votes)) command(room, id, { t: "vote", seq: room.seq, n: room.contests.length - 1, accept }, now += 10);
};
const ready = (room, ...ids) => ids.forEach((id) => command(room, id, { t: "ready", seq: room.seq }, now += 10));

test("partida se scrie o singură dată, cu punctajele de după voturi; revanșa e altă partidă", async () => {
  const db = database("ana", "dan"), room = open(3, "ana", "dan", null);
  const answers = { p2: { tari: "Austria", orase: "Arad" }, p1: { tari: "Austria", ape: "Abcdefgh" }, p3: { orase: "Alba Iulia", tari: "Xyz" } };
  round(room, answers, "p2");
  assert.equal(room.stoppedBy, null); // prea puține răspunsuri pentru STOP
  contest(room, "p1", "ape", "p1", { p2: true, p3: true }); // 0 → 20, câștigată
  contest(room, "p1", "orase", "p2", { p1: false, p3: false }); // Arad pică: p2 10 → 0, p3 10 → 20
  contest(room, "p2", "tari", "p1", { p3: true }); // rămâne corect: pierdută
  assert.ok(!JSON.stringify(publicState(room, now)).includes('"by"'));
  ready(room, "p1", "p2", "p3");
  round(room, {});
  ready(room, "p1", "p2", "p3");
  round(room, { p1: { tari: "Austria" } });
  assert.deepEqual(room.saves, []);
  ready(room, "p1", "p2", "p3");
  assert.equal(room.phase, "finished");
  assert.equal(room.saves.length, 1);

  const [game] = room.saves;
  await saveGame(db, game);
  await saveGame(db, game); // reîncercare după un răspuns pierdut
  assert.deepEqual(["games", "game_players", "game_rounds", "game_answers", "game_contests"].map(db.rows), [1, 3, 3, 63, 3]);

  const ana = await readStats(db, "ana"), dan = await readStats(db, "dan");
  assert.deepEqual([ana.games.length, ana.wins, ana.average, ana.perRound, ana.record.score], [1, 1, 45, 15, 45]);
  assert.deepEqual([ana.gained, ana.lost, ana.solo, ana.same], [20, 0, 2, 1]);
  assert.deepEqual([ana.bestRound.n, ana.bestRound.score, ana.total.completion], [1, 25, 3 / 21]);
  assert.deepEqual(ana.contests, { total: 2, won: 2, lost: 0, tie: 0 });
  assert.deepEqual([dan.losses, dan.gained, dan.lost, dan.fast], [1, 0, 10, 2]);
  assert.deepEqual(dan.contests, { total: 1, won: 0, lost: 1, tie: 0 });
  assert.deepEqual(ana.words.tari, [{ word: "Austria", uses: 2 }]);
  assert.deepEqual([ana.total.n, ana.total.correct, ana.total.wrong, ana.total.empty, ana.total.precision], [21, 3, 0, 18, 1]);
  assert.equal(ana.letters.A.rounds, 3);
  assert.equal(ana.bestLetter, "A");
  assert.equal(ana.best, null); // 3 runde sunt prea puține pentru o categorie

  // Istoricul detaliat e doar al participanților cu cont.
  const full = await readGame(db, "dan", game.id);
  assert.deepEqual([full.me, full.players.map((p) => [p.seat, p.score, p.rank]), full.answers.length], ["p2", [["p1", 45, 1], ["p3", 20, 2], ["p2", 5, 3]], 63]);
  assert.deepEqual(full.contests.map((c) => c.verdict), ["accepted", "rejected", "accepted"]);
  assert.ok(!/ana|by_seat|user/.test(JSON.stringify(full)));
  assert.equal(await readGame(db, "strain", game.id), null);
  const list = await readGames(db, "ana", 1e15);
  assert.deepEqual([list.more, list.games.length, list.games[0].players.length], [false, 1, 3]);
  assert.equal((await readGames(db, "ana", list.games[0].at)).games.length, 0);

  command(room, "p1", { t: "rematch", seq: room.seq }, now);
  for (let i = 0; i < 3; i++) { round(room, {}); ready(room, "p1", "p2", "p3"); }
  assert.notEqual(room.saves[1].id, game.id);
  await saveGame(db, room.saves[1]);
  const after = await readStats(db, "ana");
  assert.deepEqual([after.games.length, after.wins, after.draws, after.streak, after.bestStreak, after.winRate], [2, 1, 1, 0, 1, 0.5]);
});

test("cine abandonează nu e clasat; o partidă părăsită de toți la mijloc nu se salvează", async () => {
  const db = database("ana", "dan"), room = open(3, "ana", "dan", "ana"); // același cont pe două locuri
  round(room, { p1: { tari: "Austria" }, p2: { tari: "Albania" }, p3: { tari: "Austria" } });
  ready(room, "p1", "p2", "p3");
  leave(room, "p2", now);
  for (let i = 0; i < 2; i++) { round(room, { p1: { orase: "Arad" } }); if (!i) ready(room, "p1", "p3"); }
  leave(room, "p1", now);
  leave(room, "p3", now); // au plecat din clasamentul final, fără „Gata”: partida e totuși jucată
  assert.equal(room.phase, "lobby");
  const [game] = room.saves;
  assert.deepEqual(game.players.map(([id, user, , , score, rounds, rank, outcome]) => [id, user, score, rounds, rank, outcome]),
    [["p1", "ana", 45, 3, 1, "win"], ["p3", null, 5, 3, 2, "loss"], ["p2", "dan", 10, 1, null, null]]);
  await saveGame(db, game);
  assert.equal((await readStats(db, "dan")).games.length, 0);
  assert.equal((await readGames(db, "dan", 1e15)).games[0].outcome, null);

  const left = open(3, "ana", "dan");
  round(left, {});
  conclude(left, now);
  leave(left, "p1", now);
  leave(left, "p2", now);
  assert.deepEqual(left.saves, []);
});

test("locul își păstrează contul când sesiunea nu poate fi citită la reconectare", () => {
  const room = open(3, "ana", "dan");
  join(room, token(0), "J1", 1, undefined, null);
  assert.equal(room.players[0].user, "ana");
});
