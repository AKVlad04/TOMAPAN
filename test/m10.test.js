// Telepatie, Lanț, Licitația și corecțiile M9: domeniile stricte, finalul la Supraviețuire.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, mayReact, privateState, publicState, tick } from "../src/game.js";
import { startsOf } from "../src/games/supravietuire.js";
import { lastLetter } from "../src/games/lant.js";
import { saveGame } from "../src/history.js";
import { readGame, readStats } from "../src/stats.js";
import { follows } from "../src/validation.js";
import { saveProposals } from "../src/words.js";
import { GAMES } from "../public/shared/games.js";
import { AUCTION, CHAIN, HEARTS } from "../public/shared/knockout.js";
import { LIBRARY } from "../public/shared/categories.js";
import { MIND } from "../public/shared/rules.js";
import { database } from "./database.js";

const token = (n) => String(n).padStart(20, "x");
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
const domainOf = (id) => LIBRARY.find((c) => c.id === id).domain;
function open(mode, n, settings = {}, users = []) {
  const room = createRoom("ABCDEF", 0, mode);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0, undefined, users[i - 1]);
  say(room, "p1", { t: "settings", settings }, 0);
  assert.equal(say(room, "p1", { t: "start" }, 1000)?.error, undefined);
  return room;
}
/** Trece de vot, cu categoria `cat`. */
function vote(room, cat = "tari") {
  assert.equal(room.phase, "choosing");
  room.options = [cat];
  tick(room, room.deadline);
  assert.deepEqual([room.phase, room.categories], ["playing", [cat]]);
  return room.startedAt;
}
const answer = (room, id, value, now) => say(room, id, { t: "answer", value }, now)?.reply;

// ---------- domeniile ----------

test("domeniile scoase nu revin niciodată; cu puține categorii vin mai puține opțiuni, cu niciuna nu se pornește", () => {
  for (const mode of ["maraton", "bomba", "ultimul", "supravietuire", "telepatie", "lant", "licitatie"]) {
    const room = createRoom("ABCDEF", 0, mode);
    for (let i = 1; i <= 3; i++) join(room, token(i), `J${i}`, 0);
    const without = GAMES[mode].settings.without.options.filter((d) => d !== "mancare");
    say(room, "p1", { t: "settings", settings: { without } }, 0);
    assert.deepEqual(room.settings.without, without, mode);
    const { pool } = publicState(room, 0);
    say(room, "p1", { t: "start" }, 10);
    for (let k = 0; k < 6 && room.phase !== "finished"; k++) {
      const seen = room.phase === "choosing" ? room.options : room.categories;
      assert.ok(seen.length && seen.every((id) => domainOf(id) === "mancare"), `${mode}: ${seen}`);
      if (room.phase === "choosing") assert.equal(seen.length, Math.min(3, pool), mode);
      tick(room, room.deadline);
    }
    const shut = createRoom("ABCDEF", 0, mode);
    for (let i = 1; i <= 3; i++) join(shut, token(i), `J${i}`, 0);
    shut.settings.without = [...without, "mancare"];
    assert.equal(publicState(shut, 0).pool, 0, mode);
    assert.match(say(shut, "p1", { t: "start" }, 10).error, /nicio categorie/);
    assert.equal(shut.phase, "lobby");
  }
});

// ---------- Supraviețuire ----------

test("Supraviețuire: după runda 15 nu mai vin baloane, după 25 prima greșeală e ultima", () => {
  const room = open("supravietuire", 3);
  const at = (round, lives, run) => { Object.assign(room, { round: round - 1, phase: "outcome", deadline: 5000 }); room.lives = { ...lives }; room.run = { ...run }; tick(room, 5000); room.categories = ["tari"]; room.letter = null; };
  for (const [round, healed] of [[HEARTS.heal, ["p1"]], [HEARTS.heal + 1, []]]) {
    at(round, { p1: 2, p2: 3, p3: 3 }, { p1: 4, p2: 0, p3: 0 });
    for (const id of ["p1", "p2", "p3"]) answer(room, id, "Franța", room.startedAt + 5);
    assert.deepEqual([room.round, room.event.healed], [round, healed]);
  }
  at(HEARTS.calm, { p1: 3, p2: 3, p3: 3 }, { p1: 0, p2: 0, p3: 0 });
  assert.equal(room.lives.p1, 3);
  at(HEARTS.calm + 1, { p1: 3, p2: 3, p3: 3 }, { p1: 0, p2: 0, p3: 0 });
  assert.deepEqual(room.lives, { p1: 1, p2: 1, p3: 1 });
  answer(room, "p1", "Franța", room.startedAt + 5);
  answer(room, "p2", "Franța", room.startedAt + 6);
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.event.out, room.alive], ["round", ["p3"], ["p1", "p2"]]);
  tick(room, room.deadline);
  room.done = {};
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.tie, room.alive.length], ["tie", true, 2], "greșesc toți: departajarea");
});

// ---------- Telepatie ----------

/** O rundă de Telepatie până la capătul prezentării; `words`: jucător → răspuns. */
function mind(room, words, cat = "tari") {
  const at = vote(room, cat);
  for (const [id, value] of Object.entries(words)) say(room, id, { t: "answers", answers: { [cat]: value }, at: { [cat]: 900 } }, at + 1000);
  tick(room, at + MIND.ms);
  assert.equal(room.phase, "collecting");
  tick(room, room.deadline);
  assert.equal(room.phase, "results");
  return room.reveal.at + room.reveal.ms;
}
const totals = (room) => Object.fromEntries(room.results.players.map((p) => [p.id, p.total]));
const ready = (room, at) => { for (const p of room.players) say(room, p.id, { t: "ready" }, at); };

test("Telepatie: 10 puncte pentru fiecare potrivire, orice alias; singur, gol sau greșit, nimic; de la trei jucători", () => {
  const two = createRoom("ABCDEF", 0, "telepatie");
  for (let i = 1; i <= 2; i++) join(two, token(i), `J${i}`, 0);
  assert.match(say(two, "p1", { t: "start" }, 1).error, /minimum 3/);

  const room = open("telepatie", 6), at = vote(room);
  say(room, "p1", { t: "answers", answers: { tari: "prea devreme" } }, at - 100);
  say(room, "p1", { t: "answers", answers: { tari: "Franța" } }, at + 100);
  assert.equal(room.answers.p1.tari, "Franța");
  assert.ok(!JSON.stringify(publicState(room, at + 200)).includes("Franța"), "secret până la rezultate");
  assert.equal(room.deadline, at + 7000);
  const words = { p2: "franta", p3: "Republica Franceză", p4: "Spania", p5: "Zzuzu", p6: "" };
  for (const [id, value] of Object.entries(words)) say(room, id, { t: "answers", answers: { tari: value } }, at + 300);
  say(room, "p4", { t: "answers", answers: { tari: "Franța" } }, at + MIND.ms + 1200); // prea târziu
  tick(room, at + MIND.ms + 1200);
  tick(room, room.deadline);
  assert.deepEqual(totals(room), { p1: 20, p2: 20, p3: 20, p4: 0, p5: 0, p6: 0 });
});

test("Telepatie: unirea prin vot adaugă potriviri, nu strică nimic din dicționar și ajunge la administrator ca alias", async () => {
  const room = open("telepatie", 4), end = mind(room, { p1: "Franța", p2: "Țara Cocoșului", p3: "Spania", p4: "Spania" });
  assert.deepEqual(totals(room), { p1: 0, p2: 0, p3: 10, p4: 10 });
  const cells = room.results.cells.tari, merge = (id, into, by = "p3") => say(room, by, { t: "contest", cat: "tari", id: cells[id].id, into: cells[into].id }, end + 1);
  const cast = (n, list) => list.forEach((accept, i) => say(room, `p${i + 1}`, { t: "vote", n, accept }, end + 2));
  merge("p1", "p2");
  assert.deepEqual([room.contests[0].id, room.contests[0].into], [cells.p2.id, cells.p1.id], "rămâne cel din dicționar");
  assert.equal(publicState(room, end).vote.voters.length, 4, "votează și autorii");
  cast(0, [true, true, true, false]);
  assert.deepEqual(totals(room), { p1: 10, p2: 10, p3: 10, p4: 10 });
  merge("p1", "p3");
  cast(1, [false, false, true, true]); // egalitate: rămâne cum era
  assert.deepEqual(totals(room), { p1: 10, p2: 10, p3: 10, p4: 10 });
  assert.equal(cells.p3.status, "valid");
  assert.equal(merge("p2", "p1")?.error, undefined);
  assert.equal(room.contests.length, 2, "deja unite");

  const db = database();
  await saveProposals(db, room.proposals, 1);
  await saveProposals(db, [{ category: "tari", id: "taracocosului", name: "Tara Cocosului", voted: false }], 2);
  const { alias_of, alias_name, voted } = await db.prepare("SELECT * FROM proposals").first();
  assert.deepEqual([alias_of, alias_name, voted], [cells.p1.id, "Franța", 1]);
});

test("Telepatie: fiecare pereche are seria ei, +5 la fiecare trei runde la rând; o rundă fără potrivire o rupe", async () => {
  const db = database("a"), room = open("telepatie", 3, { rounds: 7 }, ["a"]), bonus = [];
  const play = (words) => {
    const end = mind(room, words), { seq, results: { cells } } = room;
    ready(room, end - 10);
    assert.equal(room.seq, seq, "nu înainte de capătul prezentării");
    ready(room, end + 10);
    bonus.push(["p1", "p2", "p3"].map((id) => cells.tari[id].bonus ?? 0).join());
    if (room.streaks.length && room.phase === "results") {
      assert.equal(room.seq, seq, "întâi se văd seriile");
      say(room, "p1", { t: "start" }, end + 20);
      assert.equal(room.seq, seq);
      tick(room, room.deadline);
    }
  };
  const all = { p1: "Franța", p2: "Franța", p3: "Franța" }, two = { p1: "Franța", p2: "Franța", p3: "Spania" };
  for (const words of [two, two, all, all, all, two, all]) play(words);
  // p1–p2: rundele 3 și 6; p1–p3 și p2–p3: 3, 4, 5, apoi se rup
  assert.deepEqual(bonus, ["0,0,0", "0,0,0", "5,5,0", "0,0,0", "5,5,10", "5,5,0", "0,0,0"]);
  assert.equal(room.phase, "finished");
  assert.deepEqual(room.standings.map((p) => [p.id, p.score, p.rank]), [["p1", 125, 1], ["p2", 125, 1], ["p3", 90, 3]]);
  await saveGame(db, room.saves[0]);
  const { modes: [stats] } = await readStats(db, "a");
  assert.deepEqual([stats.mode, stats.record, stats.bonus], ["telepatie", 125, 15]);
});

// ---------- Lanț ----------

test("Lanț: categoriile au litere de pornire și continuări", () => {
  for (const cat of CHAIN) {
    const letters = startsOf(cat);
    assert.ok(letters.length >= 2, cat);
    for (const l of letters) assert.ok(follows(cat, l, []), `${cat} ${l}`);
  }
  assert.deepEqual(["Franța", "Formula 1", "Bacău", "St. Louis"].map(lastLetter), ["A", "A", "U", "S"]);
});

test("Lanț: ultima literă cere următorul răspuns; ce s-a dat nu se repetă; la timp expirat se rupe și costă o viață", () => {
  const room = open("lant", 3), at = vote(room), order = [room.turn];
  room.letter = room.first = "F";
  assert.equal(room.deadline, at + 10_000 + 350);
  const other = room.alive.find((id) => id !== room.turn);
  assert.equal(answer(room, other, "Franța", at + 10), undefined, "nu e rândul lui");
  assert.equal(answer(room, room.turn, "Spania", at + 20).why, "letter");
  assert.equal(answer(room, room.turn, "Fzzz", at + 30).why, "unknown");
  answer(room, room.turn, "franta", at + 1000);
  assert.deepEqual([room.letter, room.used[0].name, room.startedAt, room.deadline], ["A", "Franța", at + 1000, at + 11_350]);
  order.push(room.turn);
  answer(room, room.turn, "Austria", at + 2000);
  order.push(room.turn);
  assert.equal(new Set(order).size, 3, "pe rând, toți");
  assert.equal(answer(room, room.turn, "Austria", at + 2100).why, "used");
  const loser = room.turn;
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.event.id, room.event.n, room.lives[loser], room.game.rounds[0]], ["rupt", loser, 2, 2, [1, "F", loser]]);
  tick(room, room.deadline);
  assert.equal(room.phase, "choosing", "lanț nou, categorie nouă");
  room.lives[order[0]] = 1;
  vote(room);
  assert.equal(room.turn, order[0], "începe următorul la rând");
  tick(room, room.deadline);
  assert.deepEqual([room.event.out, room.alive.length], [[order[0]], 2]);
});

test("Lanț: fără nicio continuare în dicționar se încheie fără pierderi, iar ultimul rămas câștigă", () => {
  const room = open("lant", 2), at = vote(room, "judete"), id = room.turn; // toate județele cu D sunt date, iar „Vrancea” n-are pe ce continua când A e epuizat
  room.letter = "V";
  for (const x of ["alba", "arad", "arges"]) room.used.push({ id: x, by: id, name: x });
  answer(room, id, "Vrancea", at + 10);
  assert.deepEqual([room.event?.kind, room.lives], ["capat", { p1: 3, p2: 3 }]);
  tick(room, room.deadline);
  room.lives = { p1: 1, p2: 1 };
  vote(room);
  const loser = room.turn, winner = loser === "p1" ? "p2" : "p1";
  tick(room, room.deadline);
  tick(room, room.deadline);
  assert.deepEqual([room.phase, room.standings.map((p) => p.id)], ["finished", [winner, loser]]);
});

// ---------- Licitația ----------

const TARI = ["Franța", "Spania", "Italia", "Germania", "Portugalia", "Austria"];
/** Licitația până la probă: primul oferă `n`, ceilalți spun Pas; `guesses`: jucător → prezicere. */
function sell(room, n, guesses = {}) {
  let now = vote(room);
  const first = room.turn;
  say(room, first, { t: "bid", n }, now += 10);
  while (room.stage === "oferte") say(room, room.turn, { t: "pass" }, now += 10);
  assert.deepEqual([room.stage, room.bidder, room.bid], ["adjudecat", first, n]);
  tick(room, room.deadline);
  assert.equal(room.stage, "preziceri");
  now = room.startedAt + 100;
  for (const id of room.alive.filter((x) => x !== first)) say(room, id, { t: "guess", yes: guesses[id] ?? true }, now);
  assert.equal(room.stage, "proba");
  return first;
}

test("Licitația: ofertele cresc pe rând, timpul expirat e Pas, ultimul rămas câștigă", () => {
  const room = open("licitatie", 3), at = vote(room), [a, b] = [0, 1].map((i) => room.alive[(room.alive.indexOf(room.turn) + i) % 3]);
  assert.equal(room.deadline, at + AUCTION.turn + 350);
  say(room, b, { t: "bid", n: 5 }, at + 5); // nu e rândul lui
  assert.equal(room.bid, 0);
  say(room, a, { t: "bid", n: 3 }, at + 10);
  for (const n of [3, 2, 4.5, "9", 1000]) say(room, b, { t: "bid", n }, at + 20);
  assert.deepEqual([room.turn, room.bid], [b, 3]);
  say(room, b, { t: "bid", n: 8 }, at + 30);
  tick(room, room.deadline); // al treilea nu apucă
  assert.deepEqual([room.running, room.turn], [[a, b].sort(), a]);
  say(room, a, { t: "pass" }, room.startedAt + 10);
  assert.deepEqual([room.stage, room.bidder, room.bid], ["adjudecat", b, 8]);
});

test("Licitația: reușita, eșecul, prezicerile secrete, scorul negativ și fișa partidei", async () => {
  const db = database("a", "b", "c"), room = open("licitatie", 3, { rounds: 3 }, ["a", "b", "c"]), a = sell(room, 3, { p1: true, p2: true, p3: false });
  const [yes, no] = [true, false].map((v) => Object.keys(room.guesses).find((id) => room.guesses[id] === v)), at = room.startedAt;
  assert.deepEqual([room.deadline, publicState(room, at).guessed.length, "guesses" in publicState(room, at)], [at + 120_350, 2, false]);
  if (yes) assert.equal(privateState(room, yes).guess, true);
  assert.deepEqual([mayReact(room, a), mayReact(room, yes ?? no)], [false, true]);
  assert.equal(answer(room, yes ?? no, "Franța", at + 5), undefined);
  answer(room, a, "Franța", at + 10);
  assert.equal(answer(room, a, "Republica Franceză", at + 20).why, "used");
  assert.equal(answer(room, a, "Zzuzu", at + 30).why, "unknown");
  answer(room, a, "Spania", at + 40);
  assert.equal(room.phase, "playing");
  answer(room, a, "Italia", at + 50);
  assert.deepEqual([room.phase, room.event.ok, room.event.got, room.event.gain[a]], ["outcome", true, 3, 9]);
  if (yes) assert.equal(room.event.gain[yes], 10);
  if (no) assert.equal(room.event.gain[no], 0);

  tick(room, room.deadline);
  assert.equal(room.round, 2);
  const b = sell(room, 15, { p1: false, p2: false, p3: false }), before = room.game.players[b].score;
  assert.notEqual(b, a, "începe altcineva");
  answer(room, b, "Franța", room.startedAt + 10);
  tick(room, room.deadline);
  assert.deepEqual([room.event.ok, room.event.got, room.game.players[b].score], [false, 1, before - 15]);
  tick(room, room.deadline);
  const c = sell(room, 1);
  assert.equal(new Set([a, b, c]).size, 3);
  answer(room, c, "Franța", room.startedAt + 10);
  tick(room, room.deadline);
  assert.equal(room.phase, "finished");
  const [game] = room.saves;
  await saveGame(db, game);
  const full = await readGame(db, "a", game.id);
  for (const p of full.players) assert.equal(full.answers.filter((x) => x.seat === p.seat).reduce((s, x) => s + x.points, 0), p.score, "punctele rundelor dau scorul");
  assert.deepEqual(full.players.map((p) => p.score), room.standings.map((p) => p.score));
});

test("Licitația: fără nicio ofertă se schimbă categoria în aceeași rundă; cine pleacă nu blochează jocul", () => {
  const room = open("licitatie", 4);
  vote(room);
  while (room.phase === "playing") tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.game.rounds.length], ["nimeni", 0]);
  tick(room, room.deadline);
  assert.deepEqual([room.phase, room.round], ["choosing", 1]);
  const at = vote(room), [a, b] = [room.turn, room.alive[(room.alive.indexOf(room.turn) + 1) % 4]];
  say(room, a, { t: "bid", n: 4 }, at + 1);
  say(room, b, { t: "bid", n: 6 }, at + 2);
  leave(room, b, at + 3);
  assert.deepEqual([room.bidder, room.bid, room.stage], [a, 4, "oferte"]);
  for (let k = 0; k < 2; k++) say(room, room.turn, { t: "pass" }, room.startedAt + 1);
  assert.equal(room.stage, "adjudecat");
  join(room, token(9), "Nou", at + 5);
  leave(room, a, at + 6);
  assert.deepEqual([room.event.kind, room.phase], ["plecat", "outcome"]);
  tick(room, room.deadline);
  assert.ok(room.alive.includes(room.players.at(-1).id), "cine a intrat între timp joacă de acum");
});
