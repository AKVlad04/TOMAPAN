import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, publicState, setOffline, tick } from "../src/game.js";
import { pickLetter, scoreRound } from "../src/scoring.js";
import { stopRule } from "../public/shared/rules.js";

const token = (n) => String(n).padStart(20, "x");
const seven = (v) => Object.fromEntries(["tari", "orase", "munti", "ape", "plante", "animale", "nume"].map((c) => [c, v]));

/** Cameră cu n jucători, cu runda pornită la momentul 10_000. */
function playing(n, settings = {}) {
  const room = createRoom("ABCDEF", 0);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0);
  command(room, "p1", { t: "settings", seq: 0, settings }, 0);
  command(room, "p1", { t: "start", seq: 0 }, 1000);
  tick(room, 10_000);
  assert.equal(room.phase, "playing");
  return room;
}

test("punctaj 20 / 10 / 5 / 0", () => {
  const round = (answers) => scoreRound({ letter: "A", categories: ["tari"], answers }).totals;
  assert.deepEqual(round({ a: { tari: "Austria" }, b: { tari: "Atlantida" }, c: {} }), { a: 20, b: 0, c: 0 });
  assert.deepEqual(round({ a: { tari: "Austria" }, b: { tari: " AUSTRIA" }, c: { tari: "Albania" } }), { a: 5, b: 5, c: 10 });
  assert.deepEqual(round({ a: { tari: "Brazilia" } }), { a: 0 });
});

test("litere fără repetare până la epuizare", () => {
  const used = [];
  assert.deepEqual([1, 2, 3].map(() => pickLetter("ABC", used)).sort(), ["A", "B", "C"]);
  const last = used.at(-1);
  assert.notEqual(pickLetter("ABC", used), last);
});

test("pragurile STOP", () => {
  const need = (ms, s) => stopRule(ms, s, 7).need;
  assert.deepEqual([0, 29_999, 30_000, 44_999, 45_000].map((t) => need(t, 60)), [7, 7, 6, 6, 5]);
  assert.deepEqual([0, 45_000, 75_000, 119_999, 120_000].map((t) => need(t, 0)), [7, 6, 5, 5, 0]);
});

test("STOP: prag, blocare, grație limitată de timp, sincronizare finală", () => {
  const room = playing(2);
  const stop = (answers, now) => command(room, "p1", { t: "stop", seq: 1, answers }, now);
  assert.ok(stop({ tari: "x" }, 11_000).error);
  stop(seven("x"), 68_000);
  assert.equal(room.phase, "grace");
  assert.equal(room.deadline, 70_000); // mai erau 2 s din 60
  command(room, "p1", { t: "answers", seq: 1, answers: seven("schimbat") }, 68_500);
  assert.equal(room.answers.p1.tari, "x");
  tick(room, 70_000);
  assert.equal(room.phase, "collecting");
  room.letter = "A";
  command(room, "p2", { t: "answers", seq: 1, answers: { tari: "Austria" }, final: true }, 70_100);
  assert.equal(room.phase, "results");
  assert.equal(room.players[1].score, 20);
});

test("comenzile rundei anterioare sunt ignorate", () => {
  const room = playing(2, { grace: 0 });
  tick(room, 80_000);
  tick(room, 90_000);
  command(room, "p1", { t: "start", seq: 1 }, 91_000);
  command(room, "p1", { t: "start", seq: 1 }, 91_001);
  assert.equal(room.round, 2);
  tick(room, 95_000);
  command(room, "p2", { t: "stop", seq: 1, answers: seven("x") }, 96_000);
  command(room, "p2", { t: "answers", seq: 1, answers: seven("x") }, 96_000);
  assert.equal(room.phase, "playing");
  assert.deepEqual(room.answers.p2, {});
});

test("gazda se transferă la plecare și la deconectare; locul se eliberează", () => {
  const room = playing(3);
  leave(room, "p1", 11_000);
  assert.equal(room.host, "p2");
  setOffline(room, "p2", 12_000);
  tick(room, 41_999);
  assert.equal(room.host, "p2");
  tick(room, 42_000);
  assert.equal(room.host, "p3");
  tick(room, 132_000);
  assert.deepEqual(publicState(room, 0).players.map((p) => p.id), ["p3"]);
});

test("starea publică nu conține răspunsuri, tokenuri sau litera înainte de start", () => {
  const room = playing(2);
  command(room, "p2", { t: "answers", seq: 1, answers: { tari: "SecretulMeu" } }, 11_000);
  const json = JSON.stringify(publicState(room, 11_000));
  assert.ok(!json.includes("SecretulMeu") && !json.includes(token(1)));
  room.phase = "starting";
  assert.equal(publicState(room, 0).letter, null);
});
