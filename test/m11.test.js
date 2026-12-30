// Cucerește alfabetul și Ghicește: literele se iau o singură dată, punctele scad cu fiecare indiciu, nimic secret nu pleacă de pe server, provocările sunt în regulă.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, privateState, publicState, setOffline, tick } from "../src/game.js";
import { boardOf } from "../src/games/alfabet.js";
import { saveGame } from "../src/history.js";
import { FIELDS, RIDDLES, keysOf, verdict } from "../src/riddles.js";
import { readGame, readStats } from "../src/stats.js";
import { normalize } from "../src/text.js";
import { ALPHABET, CLUES, CONQUEST } from "../public/shared/knockout.js";
import { database } from "./database.js";

const token = (n) => String(n).padStart(20, "x");
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
const answer = (room, id, value, now) => say(room, id, { t: "answer", value }, now)?.reply;
function open(mode, n, settings = {}, users = []) {
  const room = createRoom("ABCDEF", 0, mode);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0, undefined, users[i - 1]);
  say(room, "p1", { t: "settings", settings }, 0);
  assert.equal(say(room, "p1", { t: "start" }, 1000)?.error, undefined);
  return room;
}

// ---------- Cucerește alfabetul ----------

function vote(room, cat) {
  room.options = [cat];
  tick(room, room.deadline);
  assert.deepEqual([room.phase, room.categories], ["playing", [cat]]);
  return room.startedAt;
}

test("Alfabet: orice categorie are o tablă cu cel puțin opt litere", () => {
  for (const cat of ALPHABET) assert.ok(boardOf(cat).length >= 8, `${cat}: ${boardOf(cat)}`);
  assert.equal(new Set(ALPHABET).size, ALPHABET.length);
});

test("Alfabet: aceeași literă cerută în aceeași clipă o ia un singur jucător; restul primesc motivul și zero puncte", () => {
  const room = open("alfabet", 3), at = vote(room, "animale");
  assert.equal(room.deadline, at + CONQUEST.ms + 350);
  assert.equal(answer(room, "p1", "Leu", at - 1), undefined, "nu înainte de start");
  assert.equal(answer(room, "p1", "leul", at + 50).ok, true);
  assert.deepEqual(answer(room, "p2", "Lup", at + 50), { t: "judged", ok: false, value: "Lup", why: "taken", letter: "L", by: "p1" });
  assert.equal(answer(room, "p2", "Zzuzu", at + 60).why, "unknown");
  assert.equal(answer(room, "p2", "Urs", at + 70).ok, true);
  assert.equal(answer(room, "p1", "Lup", at + 80).why, "taken");
  assert.deepEqual(publicState(room, at).owners, { L: { by: "p1", name: "Leu" }, U: { by: "p2", name: "Urs" } });
  assert.deepEqual(publicState(room, at).players.map((p) => [p.score, p.letters]), [[10, 1], [10, 1], [0, 0]]);
  leave(room, "p2", at + 90);
  assert.equal(answer(room, "p3", "Urs polar", at + 95).why, "taken", "litera rămâne luată");
  room.board = ["L", "U", "V"];
  answer(room, "p3", "Vulpe", at + 100);
  assert.deepEqual([room.phase, room.done], ["outcome", 1], "tabla plină încheie runda");
});

test("Alfabet: litera fără termenul geografic, tabla nouă la fiecare rundă, scorul cumulat, fișa și statisticile", async () => {
  const db = database("a", "b"), room = open("alfabet", 2, { rounds: 3 }, ["a", "b"]);
  let at = vote(room, "insule");
  room.board = ["C", "M"];
  assert.equal(answer(room, "p1", "Insula Creta", at + 5).ok, true);
  assert.equal(room.owners.C.by, "p1");
  assert.equal(answer(room, "p2", "Sicilia", at + 6).why, "off");
  tick(room, room.deadline);
  assert.equal(room.phase, "outcome", "expiră timpul");
  tick(room, room.deadline);
  at = vote(room, "tari");
  assert.deepEqual(room.owners, {});
  answer(room, "p1", "Franța", at + 5);
  answer(room, "p2", "Statele Unite", at + 6);
  assert.equal(answer(room, "p2", "America", at + 7).why, "used", "același răspuns, sub alt nume, pe altă literă");
  tick(room, room.deadline);
  tick(room, room.deadline);
  vote(room, "tari");
  tick(room, room.deadline);
  tick(room, room.deadline);
  assert.equal(room.phase, "finished");
  assert.deepEqual(room.standings.map((p) => [p.id, p.score, p.rank]), [["p1", 20, 1], ["p2", 10, 2]]);
  await saveGame(db, room.saves[0]);
  assert.equal((await readStats(db, "a")).modes[0].tens, 2);
});

// ---------- Ghicește ----------

const name = (room) => RIDDLES.get(room.riddle).name;

test("Ghicește: 100, 80, 60, 40, 20 după indiciu, indiferent de ordine; o încercare la fiecare; nimic secret nu pleacă", async () => {
  const db = database("a"), room = open("ghiceste", 5, { rounds: 3 }, ["a"]), r = RIDDLES.get(room.riddle);
  const leaks = (id) => { const sent = JSON.stringify([publicState(room, 0), privateState(room, id)]); return sent.includes(JSON.stringify(r.name)) || sent.includes(r.id) || r.clues.slice(room.step).some((c) => sent.includes(JSON.stringify(c).slice(1, -1))); };
  assert.equal(leaks("p1"), false, "nici înainte de primul indiciu");
  assert.equal(answer(room, "p1", r.name, room.startedAt - 1), undefined);
  for (let step = 1; step <= 5; step++) {
    tick(room, room.deadline);
    const at = room.startedAt;
    assert.deepEqual([room.step, publicState(room, at).clues, room.deadline], [step, r.clues.slice(0, step), at + CLUES.ms]);
    const { reply, cast } = say(room, "p5", { t: "answer", value: "Zzuzu" }, at + 500);
    assert.deepEqual([reply.why, cast], ["wrong", { t: "slip", id: "p5" }]);
    assert.equal(answer(room, "p5", r.name, at + 600), undefined, "a doua încercare la același indiciu");
    if (step < 5) {
      const value = step === 2 ? r.name.toUpperCase() : r.name;
      assert.equal(answer(room, `p${step}`, value, at + 700).ok, true);
      assert.equal(room.game.players[`p${step}`].score, CLUES.points[step - 1]);
      assert.equal(answer(room, `p${step}`, r.name, at + 800), undefined, "a ghicit deja");
      assert.deepEqual([leaks("p5"), privateState(room, `p${step}`).solution], [false, r.name]);
    }
  }
  assert.deepEqual([room.phase, publicState(room, 0).solution, publicState(room, 0).clues.length], ["outcome", r.name, 5], "au ghicit sau au încercat toți");
  assert.deepEqual(publicState(room, 0).players.map((p) => p.score), [100, 80, 60, 40, 0]);

  tick(room, room.deadline);
  assert.notEqual(room.riddle, r.id);
  while (room.phase !== "finished") tick(room, room.deadline);
  assert.equal(room.standings[0].id, "p1");
  await saveGame(db, room.saves[0]);
  const { modes: [stats] } = await readStats(db, "a"), game = await readGame(db, "a", room.saves[0].id);
  assert.deepEqual([stats.record, stats.fast], [100, 1]);
  assert.deepEqual(game.answers.filter((a) => a.n === 1).map((a) => [a.points, a.name]), [100, 80, 60, 40, 0].map((p) => [p, r.name]));
});

test("Ghicește: răspunsul întârziat pe drum e judecat la indiciul la care a fost scris; toți ghicesc → runda se încheie", () => {
  const room = open("ghiceste", 2);
  tick(room, room.deadline);
  tick(room, room.deadline);
  assert.equal(room.step, 2);
  answer(room, "p1", name(room), room.startedAt + 100);
  assert.deepEqual([room.guessed.p1, room.game.players.p1.score], [1, 100]);
  answer(room, "p2", name(room), room.startedAt + 5000);
  assert.deepEqual([room.phase, room.game.players.p2.score], ["outcome", 80]);
  tick(room, room.deadline);
  tick(room, room.deadline);
  answer(room, "p1", name(room), room.startedAt + 500);
  setOffline(room, "p2", room.startedAt + 600);
  assert.equal(room.phase, "outcome", "nu se așteaptă cine a pierdut conexiunea");
});

test("Ghicește: nicio provocare nu se repetă în cameră, nici după revanșă, cât mai sunt altele", () => {
  const room = open("ghiceste", 2, { rounds: 20 }), seen = [];
  for (let game = 0; game < 3; game++) {
    let field = null;
    while (room.phase !== "finished") {
      if (room.phase === "playing" && room.step === 0) { const r = RIDDLES.get(room.riddle); assert.notEqual(r.field, field); field = r.field; seen.push(r.id); }
      tick(room, room.deadline);
    }
    say(room, "p1", { t: "rematch" }, 1e9);
    if (room.phase === "lobby") say(room, "p1", { t: "start" }, 1e9);
  }
  assert.equal(seen.length, 60);
  assert.equal(new Set(seen).size, 60);
});

test("Ghicește: aliasuri, nume de familie, diacritice, articole și greșeli mici; alt răspuns din listă nu trece", () => {
  const of = (n) => [...RIDDLES.values()].find((r) => r.name === n), ok = (n, value) => verdict(of(n), value);
  for (const [n, value] of [["Simona Halep", "halep"], ["Gheorghe Hagi", "Gica Hagi"], ["Islanda", "ISLANDA"], ["Elefant", "elefantul"], ["Umbrelă", "o umbrela"], ["Queen", "trupa Queen"], ["Tesla", "tesla"], ["Nikola Tesla", "Tesla"], ["Marte", "Planeta Marte"], ["Star Wars", "razboiul stelelor"]]) assert.equal(ok(n, value), "valid", `${n}: ${value}`);
  for (const [n, value] of [["Albert Einstein", "Einstien"], ["Portugalia", "Portugala"], ["Minecraft", "Minecaft"]]) assert.equal(ok(n, value), "corrected", `${n}: ${value}`);
  for (const [n, value] of [["Islanda", "Irlanda"], ["Urs polar", "Urs brun"], ["Leu", "Lup"], ["Marte", "planeta"], ["Super Mario", "Luigi"], ["Paris", ""], ["Pepsi", "Coca-Cola"]]) assert.equal(ok(n, value), null, `${n}: ${value}`);
});

test("provocările: 500, câte 50 de domeniu, cinci indicii scurte și diferite, cu sursă, fără răspunsul în ele", () => {
  const list = [...RIDDLES.values()];
  assert.equal(list.length, 500);
  for (const field of Object.keys(FIELDS)) assert.equal(list.filter((r) => r.field === field).length, 50, field);
  const names = new Map();
  for (const r of list) {
    assert.ok(r.src && r.cat && [1, 2, 3].includes(r.level) && r.clues.length === 5 && new Set(r.clues).size === 5, r.name);
    assert.ok(!names.has(keysOf(r.name)[0]), r.name);
    names.set(keysOf(r.name)[0], r);
    const forms = [r.name, ...r.also].map(normalize).filter((f) => f.length > 2);
    for (const clue of r.clues) {
      assert.ok(clue.length >= 10 && clue.length <= 92, `${r.name}: ${clue}`);
      for (const f of forms) assert.ok(!` ${normalize(clue)} `.includes(` ${f} `), `${r.name} apare în „${clue}”`);
    }
  }
});
