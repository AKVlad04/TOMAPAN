// Fulger, Unic și Maraton: punctajul, timpul serverului, ce rămâne ascuns și schimbarea jocului în aceeași cameră.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, publicState, setOffline, tick } from "../src/game.js";
import { saveGame } from "../src/history.js";
import { scoreRound } from "../src/scoring.js";
import { readGame, readStats } from "../src/stats.js";
import { FLASH_MS, wavesOf } from "../public/shared/rules.js";
import { database } from "./database.js";

const token = (n) => String(n).padStart(20, "x");
function open(mode, settings, users = [null, null, null]) {
  const room = createRoom("ABCDEF", 0, mode);
  users.forEach((u, i) => join(room, token(i), `J${i + 1}`, 0, undefined, u));
  command(room, "p1", { t: "settings", seq: 0, settings }, 0);
  return room;
}
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
const totals = (room) => Object.fromEntries(room.results.players.map((p) => [p.id, p.total]));
/** Trece prin prezentare, apoi toți sunt gata. */
function finish(room, now) {
  while (room.reveal) say(room, room.host, { t: "next", i: room.reveal.i }, now += 200_000);
  for (const p of room.players) say(room, p.id, { t: "ready" }, now += 10);
  return now;
}

const WORDS = { tari: ["Austria", "Albania"], orase: ["Arad", "Alba Iulia"], munti: ["Alpi", "Anzi"], ape: ["Argeș", "Amazon"], plante: ["Arțar", "Afin"], animale: ["Arici", "Albină"], nume: ["Ana", "Andrei"] };
/** O rundă de Fulger, toate la litera A; `first(k)`: cine scrie primul la categoria k, sau null dacă nu scrie nimeni. */
function flash(room, first) {
  say(room, "p1", { t: "start" }, 1000);
  room.letters = Object.fromEntries(room.categories.map((c) => [c, "A"]));
  const answers = { p1: {}, p2: {} };
  room.categories.forEach((cat, k) => {
    const at = room.startedAt + k * FLASH_MS, lead = first(k);
    tick(room, at);
    if (!lead) return;
    for (const [id, ms] of [["p1", lead === "p1" ? 1000 : 2000], ["p2", lead === "p2" ? 1000 : 2000]].sort((a, b) => a[1] - b[1])) {
      answers[id][cat] = WORDS[cat][Number(id === "p2")];
      say(room, id, { t: "answers", answers: answers[id], at: { [cat]: k * FLASH_MS + ms } }, at + ms);
    }
  });
  let now = room.startedAt + 7 * FLASH_MS;
  tick(room, now);
  tick(room, now += 5000);
  assert.equal(room.phase, "results");
  return now;
}
const series = (room, id) => room.categories.map((c) => room.results.cells[c][id].bonus);

test("Fulger: +5 de la a treia categorie la rând; seria se rupe când e altul primul sau nu răspunde nimeni", () => {
  const five = open("fulger", {}, [null, null]);
  flash(five, (k) => (k < 5 ? "p1" : "p2"));
  assert.deepEqual([series(five, "p1"), series(five, "p2")], [[0, 0, 5, 5, 5, 0, 0], [0, 0, 0, 0, 0, 0, 0]]);
  assert.deepEqual(totals(five), { p1: 85, p2: 70 });
  assert.deepEqual(five.players.map((p) => p.score), [85, 70]);

  const gap = open("fulger", {}, [null, null]);
  flash(gap, (k) => (k === 2 ? null : "p1"));
  assert.deepEqual(series(gap, "p1"), [0, 0, 0, 0, 0, 5, 5]);
});

test("Fulger: un vot care schimbă verdictul recalculează și seria", () => {
  const room = open("fulger", {});
  WORDS.munti[0] = "Abcdefgh";
  let now = flash(room, (k) => (k < 5 ? "p1" : "p2"));
  WORDS.munti[0] = "Alpi";
  assert.deepEqual(series(room, "p1"), [0, 0, 0, 0, 0, 0, 0]); // la munți a greșit, deci seria a pornit din nou
  while (room.reveal) say(room, "p1", { t: "next", i: room.reveal.i }, now += 200_000);
  say(room, "p1", { t: "contest", cat: "munti", id: room.results.cells.munti.p1.id }, now);
  for (const id of ["p2", "p3"]) say(room, id, { t: "vote", n: 0, accept: true }, now += 10);
  assert.deepEqual(series(room, "p1"), [0, 0, 5, 5, 5, 0, 0]);
  assert.deepEqual([totals(room).p1, room.players[0].score], [85, 85]);
});

test("Fulger: literele viitoare rămân ascunse, iar serverul închide fiecare categorie la timp", () => {
  const room = open("fulger", {}, [null, null]);
  say(room, "p1", { t: "start" }, 1000);
  assert.deepEqual(publicState(room, 1000).letters, {});
  assert.ok(!JSON.stringify(publicState(room, 1000)).includes(JSON.stringify(room.letters)));
  tick(room, room.startedAt + 100);
  assert.deepEqual(Object.keys(publicState(room, room.startedAt).letters), ["tari"]);
  say(room, "p1", { t: "answers", answers: { orase: "Arad" }, at: {} }, room.startedAt + 200); // prea devreme
  say(room, "p1", { t: "answers", answers: { tari: "Austria" }, at: { tari: 4900 } }, room.startedAt + 5300); // scris la timp, ajuns puțin mai târziu
  assert.deepEqual([room.answers.p1.orase, room.answers.p1.tari, room.times.p1.at.tari], ["", "Austria", 4900]);
  say(room, "p1", { t: "answers", answers: { tari: "Albania" }, at: { tari: 4950 } }, room.startedAt + 7000); // categoria s-a închis
  assert.equal(room.answers.p1.tari, "Austria");
  assert.equal(say(room, "p1", { t: "stop" }, room.startedAt + 7000).quiet, true);
  assert.equal(room.phase, "playing");
});

test("Unic: 10 pentru un răspuns unic, 0 pentru toți autorii unui duplicat, fără bonus de raritate", () => {
  const score = (answers) => scoreRound({ mode: "unic", letter: "S", categories: ["tari"], answers }).totals;
  assert.deepEqual(score({ a: { tari: "SUA" }, b: { tari: "Statele Unite" }, c: { tari: "Suedia" } }), { a: 0, b: 0, c: 10 });
  assert.deepEqual(score({ a: { tari: "Suedia" }, b: { tari: "Xyz" }, c: {} }), { a: 10, b: 0, c: 0 });
});

test("Unic cu o singură categorie: alta în fiecare rundă, STOP cu un răspuns", () => {
  const room = open("unic", { format: "una", rounds: 3 }), seen = [];
  let now = 1000;
  say(room, "p1", { t: "start" }, now);
  for (let i = 0; i < 3; i++) {
    assert.equal(room.categories.length, 1);
    seen.push(room.categories[0]);
    tick(room, room.deadline);
    now = room.startedAt + 59_000;
    assert.ok(say(room, "p1", { t: "stop", answers: {} }, now).error);
    say(room, "p1", { t: "stop", answers: { [room.categories[0]]: "ceva" } }, now);
    assert.equal(room.stoppedBy, "p1");
    for (let k = 0; k < 3 && room.phase !== "results"; k++) tick(room, now = room.deadline);
    now = finish(room, now);
  }
  assert.equal(room.phase, "finished");
  assert.equal(new Set(seen).size, 3);
});

/** Pornește runda de Maraton și votează toți aceeași categorie. */
function choose(room, cat, now = 1000) {
  say(room, "p1", { t: "start" }, now);
  room.options[0] = cat;
  for (const p of room.players) say(room, p.id, { t: "pick", i: 0, n: 0 }, now + 1000);
  assert.deepEqual([room.phase, room.categories], ["playing", [cat]]);
}
/** O rundă de Maraton, la țări dacă nu se cere altfel; `words`: jucător → răspunsuri. */
function marathon(room, words, cat = "tari") {
  choose(room, cat);
  let now = room.startedAt;
  for (const [id, list] of Object.entries(words)) list.forEach((w, i) => say(room, id, { t: "answers", from: i, words: [w] }, now += 10));
  tick(room, now = room.deadline);
  tick(room, now += 5000);
  return now;
}

test("Maraton: 10 unic, 5 comun, 0 greșit; aceeași entitate se numără o dată, orice alias ar avea", () => {
  const room = open("maraton", { rounds: 1 });
  marathon(room, { p1: ["SUA", "Statele Unite", "America", "Olanda", "Abcdefgh"], p2: ["Țările de Jos", "Franța"], p3: ["franta", "Franța", "Peru"] });
  assert.deepEqual(totals(room), { p1: 15, p2: 10, p3: 15 });
  const { p1, p3 } = room.results.cells.tari;
  assert.deepEqual([p1.map((c) => c.points), p3.map((c) => c.points)], [[10, 0, 0, 5, 0], [5, 0, 10]]);
  assert.deepEqual(wavesOf(room.results).waves.map((w) => [w.kind, w.n]), [["wrong", 1], ["common", 2], ["unique", 2]]);
});

test("Maraton: inițiala o dă răspunsul, cu sau fără termenul geografic din față", () => {
  const score = (cat, a, b) => scoreRound({ mode: "maraton", categories: [cat], answers: { a: [a], b: [b] } }).totals;
  assert.deepEqual(score("ape", "Marea Neagră", "marea neagra"), { a: 5, b: 5 });
  assert.deepEqual(score("munti", "Munții Bucegi", "Bucegi"), { a: 5, b: 5 });
  assert.deepEqual(score("ape", "123", ""), { a: 0, b: 0 });
});

test("Maraton: răspunsurile celorlalți și corectitudinea rămân ascunse; retrimiterea nu dublează nimic", () => {
  const room = open("maraton", { seconds: 60 });
  choose(room, "tari");
  const t = room.startedAt;
  say(room, "p1", { t: "answers", from: 0, words: ["Peru"] }, t - 1); // înainte de start
  assert.equal(room.answers.p1.length, 0);
  say(room, "p1", { t: "answers", from: 0, words: ["Peru", "Cuba"] }, t + 100);
  say(room, "p1", { t: "answers", from: 0, words: ["Peru", "Cuba", "Chile"] }, t + 200);
  assert.deepEqual(room.answers.p1, ["Peru", "Cuba", "Chile"]);
  for (const bad of [{ from: 9, words: ["x"] }, { from: -1, words: ["x"] }, { words: "x" }, {}]) say(room, "p1", { t: "answers", ...bad }, t + 300);
  assert.equal(room.answers.p1.length, 3);
  const seen = JSON.stringify(publicState(room, t + 300));
  assert.ok(!/Peru|Cuba|Chile|valid/.test(seen));
  assert.equal(publicState(room, t + 300).players[0].filled, 3);
  setOffline(room, "p1", t + 400);
  tick(room, t + 31_000);
  assert.equal(room.host, "p2");
  join(room, token(0), "J1", t + 31_100);
  assert.equal(room.answers.p1.length, 3);
});

test("Maraton: cel mult trei contestații pe rundă de jucător; votul mută punctele", () => {
  const room = open("maraton", { rounds: 1 });
  let now = marathon(room, { p1: ["Aaaaaq", "Bbbbbq", "Cccccq", "Dddddq"], p2: ["Peru"] }) + 200_000;
  const contest = (id) => say(room, "p1", { t: "contest", cat: "tari", id }, now += 10), ids = room.results.cells.tari.p1.map((c) => c.id);
  for (const id of ids.slice(0, 3)) assert.equal(contest(id)?.error, undefined);
  assert.ok(contest(ids[3]).error);
  for (const id of ["p2", "p3"]) say(room, id, { t: "vote", n: 0, accept: true }, now += 10);
  assert.equal(totals(room).p1, 10);
});

test("gazda schimbă jocul după podium: aceiași jucători, scor zero, fără urme din jocul vechi", () => {
  const room = open("fulger", { rounds: 1 });
  finish(room, flash(room, () => "p1"));
  assert.equal(room.phase, "finished");
  assert.ok(say(room, "p2", { t: "mode", mode: "maraton" }, 1e6).error);
  say(room, "p1", { t: "mode", mode: "unic" }, 1e6);
  assert.deepEqual([room.phase, room.mode, room.letters, room.players.map((p) => p.score)], ["lobby", "unic", null, [0, 0, 0]]);
  say(room, "p1", { t: "start" }, 1e6);
  assert.equal(room.phase, "starting");
  leave(room, "p3", 1e6);
});

test("istoricul ține minte jocul; statisticile Clasic nu văd celelalte jocuri", async () => {
  const db = database("ana", "dan"), rush = open("fulger", { rounds: 1 }, ["ana", "dan"]), run = open("maraton", { rounds: 1 }, ["ana", "dan"]);
  finish(rush, flash(rush, () => "p1"));
  finish(run, marathon(run, { p1: ["Peru", "Cuba", "Peru"], p2: ["Cuba"] }));
  for (const room of [rush, run]) await saveGame(db, room.saves[0]);
  const ana = await readStats(db, "ana");
  assert.deepEqual([ana.games.length, ana.total.n, ana.bestRound], [0, 0, null]);
  assert.deepEqual(ana.modes.map((m) => ({ ...m })), [
    { mode: "fulger", games: 1, wins: 1, average: 95, record: 95, tens: 7, bonus: 25, stops: 0, finals: 1, fast: 7 },
    { mode: "maraton", games: 1, wins: 1, average: 15, record: 15, tens: 1, bonus: 0, stops: 0, finals: 1, fast: 0 },
  ]);
  const full = await readGame(db, "dan", run.saves[0].id);
  assert.deepEqual([full.mode, full.rounds[0].letter, full.answers.length], ["maraton", "", 4]);
  assert.equal((await readGame(db, "ana", rush.saves[0].id)).rounds[0].letter, "AAAAAAA");
});
