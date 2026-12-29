// Jocurile de eliminare: fitilul secret, protecția la transfer, viețile și departajările, scaunele, spectatorii și fișa partidei.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, mayReact, privateState, publicState, setOffline, leave, tick } from "../src/game.js";
import { catcher } from "../src/games/bomba.js";
import { lettersOf } from "../src/games/supravietuire.js";
import { saveGame } from "../src/history.js";
import { readGame, readStats } from "../src/stats.js";
import { baseOf, checkNow } from "../src/validation.js";
import { GAMES, playable } from "../public/shared/games.js";
import { BOMB, ELIGIBLE, FIELDS, HEARTS, QUICK, limitOf } from "../public/shared/knockout.js";
import { LIBRARY } from "../public/shared/categories.js";
import { database } from "./database.js";

const token = (n) => String(n).padStart(20, "x");
const TARI = ["Franța", "Spania", "Italia", "Germania", "Portugalia", "Austria", "Belgia", "Grecia", "Turcia", "Norvegia", "Suedia", "Finlanda", "Polonia", "Ungaria", "Bulgaria", "Serbia", "Croația", "Albania", "Danemarca", "Irlanda"];
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
function open(mode, n, settings = {}, users = []) {
  const room = createRoom("ABCDEF", 0, mode);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0, undefined, users[i - 1]);
  say(room, "p1", { t: "settings", settings }, 0);
  assert.equal(say(room, "p1", { t: "start" }, 1000)?.error, undefined);
  return room;
}
/** Trece de vot și pune categoria „țări”; întoarce ora la care se poate răspunde. */
function play(room) {
  if (room.phase === "choosing") tick(room, room.deadline);
  assert.equal(room.phase, "playing");
  room.categories = ["tari"];
  room.letter = null;
  return room.startedAt;
}
const answer = (room, id, value, now) => say(room, id, { t: "answer", value }, now);
/** Lasă fitilul să se termine în mâna cui e bomba. */
const burn = (room) => { while (room.phase === "playing") tick(room, room.deadline); };
const outcome = (room) => { assert.equal(room.phase, "outcome"); tick(room, room.deadline); };
const ranks = (room) => Object.fromEntries(room.standings.map((p) => [p.id, p.rank]));

test("categoriile: obiective, cu dicționar, din domenii pe care gazda le poate scoate", () => {
  for (const id of ELIGIBLE) {
    const c = LIBRARY.find((x) => x.id === id);
    assert.ok(c && c.kind !== "deschisa" && baseOf(id).some(([, text]) => text), id);
  }
  assert.equal(new Set(ELIGIBLE).size, ELIGIBLE.length);
  assert.ok(!FIELDS.includes("amuzante") && FIELDS.length >= 9);
  const order = Object.keys(GAMES).map(playable);
  assert.equal(order.lastIndexOf(true) + 1, order.filter(Boolean).length, "cele jucabile sunt primele");
  for (const mode of ["bomba", "supravietuire", "ultimul"]) assert.deepEqual([playable(mode), GAMES[mode].players], [true, [2, 10]]);
});

test("litera: forma scrisă trebuie să înceapă cu ea, iar literele oferite au destule răspunsuri", () => {
  assert.equal(checkNow("fructe", "M", "măr").status, "valid");
  assert.equal(checkNow("fructe", "M", "pară").status, "invalid");
  assert.equal(checkNow("tari", "F", "franta").name, "Franța");
  assert.equal(checkNow("tari", "F", "Spania").status, "invalid");
  assert.deepEqual(lettersOf("filme"), []);
  assert.ok(QUICK.filter((c) => lettersOf(c).length).length >= 12);
  for (const c of QUICK) for (const l of lettersOf(c)) assert.match(l, /^[A-Z]$/);
});

test("Bomba: doar cine o ține răspunde, răspunsul nu se repetă, fitilul rămâne secret", () => {
  const room = open("bomba", 3, { lives: 2 }), at = play(room), first = room.holder, other = room.players.find((p) => p.id !== first).id;
  const burning = room.fuse - at;
  assert.ok(burning >= 20_000 && burning <= 45_000);
  const seen = JSON.stringify(publicState(room, at));
  assert.ok(!seen.includes(String(room.fuse)) && !("fuse" in publicState(room, at)) && !("marks" in publicState(room, at)) && publicState(room, at).deadline === null);

  answer(room, other, "Franța", at + 100);
  assert.deepEqual([room.holder, room.used.length], [first, 0]);
  assert.equal(answer(room, first, "blabla", at + 200).reply.why, "unknown");
  assert.equal(room.holder, first);
  assert.equal(answer(room, first, "franta", at + 300).reply.name, "Franța");
  const second = room.holder;
  assert.notEqual(second, first);
  assert.equal(room.since, at + 300 + BOMB.flight);
  assert.deepEqual([answer(room, second, "Republica Franceză", at + 400)?.reply.ok, answer(room, second, "FRANTA", at + 500).reply.why, room.holder], [false, "used", second]);
  assert.equal(room.players.every((p) => publicState(room, at).players.find((x) => x.id === p.id).lives === 2), true);
});

test("Bomba: explozia ia o viață, categoria se schimbă, ultimul câștigă", () => {
  const room = open("bomba", 2, { lives: 1 }), at = play(room), a = room.holder;
  answer(room, a, "Franța", at + 100);
  const b = room.holder;
  answer(room, b, "Spania", at + 1200);
  assert.equal(room.holder, a, "în doi, bomba alternează");
  burn(room);
  assert.deepEqual([room.event.kind, room.event.id, room.event.left, room.lives[a]], ["boom", a, 0, 0]);
  outcome(room);
  assert.deepEqual([room.phase, ranks(room)], ["finished", { [b]: 1, [a]: 2 }]);
});

test("Bomba: cine abia a prins-o are două secunde, iar un răspuns bun atunci o dezamorsează", () => {
  for (const saved of [true, false]) {
    const room = open("bomba", 3), at = play(room), a = room.holder;
    const late = room.fuse - 300;
    tick(room, late);
    answer(room, a, "Franța", late);
    const b = room.holder, limit = late + BOMB.flight + BOMB.grace;
    tick(room, room.deadline);
    while (room.phase === "playing" && !room.last) tick(room, room.deadline);
    assert.deepEqual([room.last, room.deadline, room.phase], [true, limit, "playing"]);
    if (saved) answer(room, b, "Spania", limit - 1);
    else tick(room, limit);
    assert.deepEqual([room.event.kind, room.lives[b]], saved ? ["safe", 3] : ["boom", 2]);
    const round = room.round;
    outcome(room);
    assert.deepEqual([room.phase, room.round], ["choosing", round + 1]);
  }
});

test("Bomba: destinatarii sunt aleși echilibrat", () => {
  const room = open("bomba", 5);
  play(room);
  room.held = {};
  let from = null;
  for (let i = 0; i < 400; i++) {
    const to = catcher(room, from);
    assert.notEqual(to, from);
    room.held[to] = (room.held[to] ?? 0) + 1;
    from = to;
    const n = Object.values(room.held);
    if (i > 20) assert.ok(Math.max(...n) - Math.min(...n) <= 3);
  }
});

test("Supraviețuire: timpul scade până la patru secunde, răspunsul identic e permis, lipsa lui costă un balon", () => {
  assert.deepEqual([1, 2, 3, 7, 20].map(limitOf), [10_000, 9000, 8000, 4000, 4000]);
  const room = open("supravietuire", 3), at = play(room);
  answer(room, "p1", "greșit de tot", at + 50);
  answer(room, "p1", "Franța", at + 100);
  answer(room, "p2", "Franta", at + 200);
  answer(room, "p1", "Spania", at + 300);
  assert.equal(room.done.p1.name, "Franța", "primul răspuns bun rămâne");
  assert.ok(!JSON.stringify(publicState(room, at)).includes("Franța"), "răspunsul se vede abia la final");
  tick(room, room.deadline);
  assert.deepEqual([room.event.lost, room.lives, room.run], [["p3"], { p1: 3, p2: 3, p3: 2 }, { p1: 1, p2: 1, p3: 0 }]);
  outcome(room);
  const next = play(room);
  for (const id of ["p1", "p2", "p3"]) answer(room, id, "Italia", next + 10);
  assert.equal(room.phase, "outcome", "au răspuns toți, runda se încheie");
});

test("Supraviețuire: cinci la rând aduc un balon înapoi, fără să treacă de trei", () => {
  const room = open("supravietuire", 2);
  for (let r = 0; r <= HEARTS.run; r++) {
    const at = play(room);
    answer(room, "p1", "Franța", at + 10);
    if (r) answer(room, "p2", "Spania", at + 20);
    else tick(room, room.deadline);
    if (r === HEARTS.run) assert.deepEqual([room.lives, room.event.healed], [{ p1: 3, p2: 3 }, ["p2"]]);
    else outcome(room);
  }
});

test("Supraviețuire: dacă își pierd toți ultimul balon deodată, primul răspuns bun câștigă", () => {
  const room = open("supravietuire", 3);
  play(room);
  room.lives = { p1: 1, p2: 1, p3: 1 };
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.alive.length, room.tie], ["tie", 3, true]);
  outcome(room);
  const old = room.categories[0];
  play(room);
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.alive.length], ["again", 3]);
  outcome(room);
  assert.notEqual(room.categories[0], old);
  answer(room, "p2", "Franța", play(room) + 10);
  assert.equal(room.event.kind, "won");
  outcome(room);
  assert.deepEqual([room.phase, ranks(room)], ["finished", { p2: 1, p1: 2, p3: 2 }]);
});

test("Ultimul rămas: răspunsul ocupat, runda până la un singur om în picioare, apoi finala până la două", () => {
  const room = open("ultimul", 3), at = play(room);
  answer(room, "p1", "Franța", at + 10);
  const no = answer(room, "p2", "franta", at + 20).reply;
  assert.deepEqual([no.why, no.by, room.standing], ["used", "p1", ["p2", "p3"]]);
  answer(room, "p2", "Spania", at + 30);
  assert.deepEqual([room.event.kind, room.event.id, room.alive], ["out", "p3", ["p1", "p2"]]);
  outcome(room);
  assert.equal(publicState(room, at).final, true);
  answer(room, "p1", "Italia", play(room) + 10);
  assert.deepEqual([room.event.kind, room.wins], ["point", { p1: 1, p2: 0 }]);
  outcome(room);
  play(room);
  tick(room, room.deadline);
  assert.equal(room.event.kind, "again", "nimeni nu a răspuns: confruntarea se repetă");
  outcome(room);
  assert.equal(room.phase, "playing");
  answer(room, "p1", "Grecia", play(room) + 10);
  assert.deepEqual([room.event.kind, room.event.out], ["won", ["p2"]]);
  outcome(room);
  assert.deepEqual([room.phase, ranks(room)], ["finished", { p1: 1, p2: 2, p3: 3 }]);
});

test("Ultimul rămas: cei rămași mai mulți în picioare se departajează, cei așezați rămân calificați", () => {
  const room = open("ultimul", 4), at = play(room);
  answer(room, "p1", "Franța", at + 10);
  tick(room, room.deadline);
  assert.deepEqual([room.event.kind, room.standing, room.alive.length], ["tie", ["p2", "p3", "p4"], 4]);
  outcome(room);
  const next = play(room);
  answer(room, "p1", "Italia", next + 5); // e deja așezat
  answer(room, "p3", "Spania", next + 10);
  answer(room, "p4", "Italia", next + 20);
  assert.deepEqual([room.event.kind, room.event.out, room.alive], ["out", ["p2"], ["p1", "p3", "p4"]]);
  outcome(room);
  assert.equal(room.phase, "choosing");
});

test("spectatorii: rămân în cameră, votează și reacționează, dar nu răspund; revanșa îi ia înapoi", () => {
  const room = open("ultimul", 4);
  let at = play(room);
  TARI.slice(0, 3).forEach((w, i) => answer(room, `p${i + 1}`, w, at + i));
  outcome(room);
  assert.deepEqual([mayReact(room, "p4"), mayReact(room, "p1")], [true, false]);
  say(room, "p4", { t: "pick", i: 0, n: 0 }, room.deadline - 100);
  assert.deepEqual(publicState(room, 0).chosen, ["p4"]);
  at = play(room);
  answer(room, "p4", "Norvegia", at + 5);
  assert.equal(room.used.length, 0);
  join(room, token(9), "Nou", at + 6);
  assert.equal(publicState(room, at).players.at(-1).alive, false);

  leave(room, "p1", at + 7);
  assert.deepEqual([room.event.kind, room.alive], ["left", ["p2", "p3"]]);
  leave(room, "p2", at + 8);
  outcome(room);
  assert.deepEqual([room.phase, ranks(room)], ["finished", { p3: 1, p2: 2, p1: 3, p4: 4 }]);
  say(room, room.host, { t: "rematch" }, at + 9);
  assert.equal(room.phase, "lobby");
  say(room, room.host, { t: "start" }, at + 10);
  assert.deepEqual(room.alive, ["p3", "p4", "p5"]);
});

test("cu toți deconectați partida așteaptă, apoi continuă cu aceleași vieți", () => {
  const room = open("supravietuire", 2);
  play(room);
  room.lives.p2 = 1;
  for (const id of ["p1", "p2"]) setOffline(room, id, room.startedAt);
  tick(room, room.deadline);
  assert.deepEqual([room.paused, room.deadline, room.phase], [true, null, "playing"]);
  join(room, token(2), "J2", 90_000);
  assert.deepEqual([room.paused, room.phase, room.lives.p2, room.startedAt > 90_000], [false, "playing", 1, true]);
});

test("fișa partidei ajunge în istoric și statistici, iar răspunsurile necunoscute se pot propune", async () => {
  const db = database("a", "b"), room = open("bomba", 2, { lives: 1 }, ["a", "b"]);
  play(room);
  room.categories = ["fructe"];
  const a = room.holder;
  answer(room, a, "Fructul Zorilor", room.startedAt + 10);
  answer(room, a, "măr", room.startedAt + 20);
  burn(room);
  outcome(room);
  assert.deepEqual(privateState(room, a).misses, [{ cat: "fructe", value: "Fructul Zorilor", sent: false }]);
  say(room, a, { t: "propose", i: 0 }, 900_000);
  say(room, a, { t: "propose", i: 0 }, 900_001);
  assert.equal(room.proposals.length, 1);
  const [game] = room.saves;
  await saveGame(db, game);
  const user = a === "p1" ? "a" : "b", full = await readGame(db, user, game.id);
  assert.deepEqual([full.players.length, full.rounds.length, full.players[0].outcome], [2, 1, "win"]);
  const { modes: [stats] } = await readStats(db, user);
  assert.deepEqual([stats.mode, stats.games, stats.wins, stats.record, stats.stops, stats.finals], ["bomba", 1, 1, 1, 0, 1]);
});
