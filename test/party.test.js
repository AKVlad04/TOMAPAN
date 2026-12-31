// Party: configurarea, punctele după loc, trecerea dintre jocuri, abandonul, revenirea, spectatorii și gazda.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, privateState, publicState, setOffline, tick } from "../src/game.js";
import { RIDDLES } from "../src/riddles.js";
import { GAMES } from "../public/shared/games.js";
import { LENGTHS, MODES, PARTY, configure, minutesOf, partyDefaults, planOf, pointsOf, rulesOf, standingsOf } from "../public/shared/party.js";

const token = (n) => String(n).padStart(20, "x");
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
let clock = 0;
function open(n, settings) {
  clock = 1000;
  const room = createRoom("ABCDEF", 0, null, true);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0);
  say(room, "p1", { t: "party", settings }, clock);
  return room;
}
const manual = (...list) => ({ pick: "manual", count: list.length, list, length: "rapid" });
/** Trece prin joc până la podiumul lui. La Ghicește, `steps`: la al câtelea indiciu răspunde fiecare. */
function play(room, steps = {}) {
  for (let guard = 0; room.phase !== "finished"; guard++) {
    assert.ok(guard < 3000, `${room.mode} s-a blocat în ${room.phase}`);
    if (room.mode === "ghiceste" && room.phase === "playing" && room.step) {
      const { step } = room;
      for (const [id, at] of Object.entries(steps)) if (at === step && room.phase === "playing") say(room, id, { t: "answer", value: RIDDLES.get(room.riddle).name }, room.startedAt + 500);
      if (room.phase !== "playing") continue;
    }
    if (room.phase === "results" && !room.deadline) { clock += 200_000; say(room, room.host, room.reveal ? { t: "next", i: room.reveal.i } : { t: "start" }, clock); continue; }
    clock = Math.max(clock, room.deadline ?? clock + 1000);
    tick(room, clock);
  }
}
const begin = (room) => { assert.equal(say(room, "p1", { t: "start" }, clock)?.error, undefined); };
const launch = (room) => { assert.equal(room.phase, "party"); clock = room.deadline; tick(room, clock); };

test("Party: punctele după loc și egalitățile", () => {
  const of = (ranks, n = ranks.length) => Object.values(pointsOf(ranks.map((rank, i) => ({ id: `p${i}`, rank })), n));
  assert.deepEqual(of([1, 2, 3, 4]), [4, 3, 2, 1]);
  assert.deepEqual(of([1, 1, 3, 4]), [3.5, 3.5, 2, 1]);
  assert.deepEqual(of([1, 2, 2, 2]), [4, 2, 2, 2]);
  assert.deepEqual(of([1, 1, 1, 1]), [2.5, 2.5, 2.5, 2.5]);
  assert.deepEqual(of([1, 2], 3), [3, 2], "cine a abandonat rămâne pe ultimul loc, fără puncte");
  const table = standingsOf(["a", "b", "c"], [{ points: { a: 3, b: 2, c: 1 } }, { points: { b: 3, a: 2 } }]);
  assert.deepEqual(table.map((p) => [p.id, p.points, p.rank]), [["a", 5, 1], ["b", 5, 1], ["c", 1, 3]]);
});

test("Party: duratele acoperă toate jocurile, fără nimic nelimitat; configurarea primește doar valori bune", () => {
  assert.equal(MODES.length, 12);
  for (const mode of MODES) for (const length of Object.keys(LENGTHS)) {
    const s = rulesOf(mode, length);
    assert.deepEqual(Object.keys(s).sort(), Object.keys(GAMES[mode].settings).sort());
    for (const k of ["rounds", "seconds", "lives"]) if (k in s) assert.ok(s[k] > 0, `${mode} ${k}`);
  }
  const s = partyDefaults();
  assert.ok(minutesOf({ ...s, length: "rapid" }) < minutesOf(s) && minutesOf(s) < minutesOf({ ...s, length: "lung" }));
  assert.deepEqual(configure(s, { count: 13, pick: "x", length: "constructor", games: ["bomba"], list: ["bomba", "bomba"] }), s);
  assert.deepEqual(configure(s, { count: 3, pick: "manual", list: ["bomba", "lant"] }), { ...s, count: 3, pick: "manual", list: ["bomba", "lant"] });
  assert.equal(planOf({ ...s, count: 12 }, 2).count, 11, "Telepatie iese singură în doi");
  assert.ok(planOf({ ...s, ...manual("telepatie", "bomba", "lant") }, 2).error);
  assert.ok(planOf({ ...s, pick: "manual", list: ["bomba"] }, 4).error);
});

test("Party: un turneu întreg, cu egalitate finală; fiecare joc se punctează și se salvează o singură dată", () => {
  const room = open(3, manual("ghiceste", "fulger", "maraton"));
  begin(room);
  assert.deepEqual(publicState(room, clock).party.run.schedule, ["ghiceste", "fulger", "maraton"]);
  launch(room);
  assert.deepEqual([room.mode, room.settings.rounds], ["ghiceste", 3]);
  play(room, { p1: 1, p2: 1, p3: 3 });
  const { run } = room.party, { seq } = room;
  assert.deepEqual(run.games, [{ mode: "ghiceste", points: { p1: 2.5, p2: 2.5, p3: 1 }, gone: [] }]);
  tick(room, clock + 1);
  assert.equal(run.games.length, 1);
  assert.equal(command(room, "p1", { t: "start", seq: seq - 1 }, clock)?.error, undefined, "o apăsare dublă de la jocul dinainte nu trece peste clasament");
  assert.equal(room.phase, "finished");
  assert.ok(say(room, "p2", { t: "start" }, clock).error, "doar gazda continuă");
  for (const id of ["p1", "p2"]) say(room, id, { t: "ready" }, clock);
  assert.equal(room.phase, "finished");
  say(room, "p3", { t: "ready" }, clock);
  assert.equal(room.phase, "party", "toți gata");
  assert.equal(publicState(room, clock).mode, null);
  launch(room);
  assert.deepEqual([room.mode, room.settings.rounds, ...room.players.map((p) => p.score)], ["fulger", 1, 0, 0, 0]);
  play(room);
  assert.deepEqual(run.games[1].points, { p1: 2, p2: 2, p3: 2 });
  say(room, "p1", { t: "start" }, clock); // gazda nu așteaptă confirmările
  launch(room);
  play(room);
  assert.equal(run.over, true);
  assert.equal(new Set(room.saves.map((g) => g.id)).size, 3);
  assert.equal(room.saves.length, 3);
  const table = standingsOf(run.ids, run.games);
  assert.deepEqual(table.filter((p) => p.rank === 1).map((p) => p.id), ["p1", "p2"]);
  say(room, "p1", { t: "rematch", again: true }, clock);
  assert.deepEqual([room.phase, room.party.run.games.length], ["party", 0], "revanșa pornește direct");
  secondRun(room);
});
function secondRun(room) {
  for (let i = 0; i < 3; i++) { launch(room); play(room); if (i < 2) say(room, "p1", { t: "start" }, clock); }
  say(room, "p1", { t: "rematch" }, clock);
  assert.deepEqual([room.phase, room.party.run, room.party.settings.count, publicState(room, clock).mode], ["lobby", null, 3, null]);
}

test("Party: abandonul nu aduce puncte, nici după revenire; cine intră pe parcurs privește până la turneul următor", () => {
  const room = open(4, manual("ghiceste", "lant", "bomba"));
  begin(room);
  launch(room);
  leave(room, "p4", clock);
  join(room, token(4), "J4", clock);
  join(room, token(5), "Nou", clock);
  const seat = (id) => publicState(room, clock).players.find((p) => p.id === id);
  assert.deepEqual([seat("p4").watching, seat("p5").watching, seat("p1").watching], [true, true, undefined]);
  play(room, { p1: 1, p2: 2, p3: 3 });
  assert.deepEqual(room.party.run.games[0], { mode: "ghiceste", points: { p1: 4, p2: 3, p3: 2 }, gone: ["p4"] });
  assert.deepEqual([seat("p4").watching, seat("p5").watching], [undefined, true]);
  say(room, "p5", { t: "ready" }, clock);
  assert.deepEqual(room.party.run.ready, [], "spectatorul nu confirmă");
  say(room, "p1", { t: "start" }, clock);
  launch(room);
  assert.deepEqual(room.alive, ["p1", "p2", "p3", "p4"]);
  play(room);
  assert.equal(room.party.run.games[1].points.p5, undefined);
  leave(room, "p2", clock);
  say(room, "p1", { t: "start" }, clock);
  launch(room);
  play(room);
  assert.equal(room.party.run.games[2].points.p2, undefined, "n-a început jocul");
  assert.equal(publicState(room, clock).party.run.people.find((p) => p.id === "p2").left, true, "își păstrează locul și punctele");
  say(room, "p1", { t: "rematch" }, clock);
  assert.deepEqual(room.players.map((p) => [p.id, p.watching]), [["p1", false], ["p3", false], ["p4", false], ["p5", false]]);
});

test("Party: clasamentul unui joc pe runde nu îi numără pe spectatori", () => {
  const room = open(2, manual("fulger", "bomba", "lant"));
  begin(room);
  launch(room);
  join(room, token(3), "Nou", clock);
  play(room);
  assert.deepEqual(room.standings.map((p) => p.id), ["p1", "p2"]);
  assert.deepEqual(room.party.run.games[0].points, { p1: 1.5, p2: 1.5 });
});

test("Party: reconectare, gazda plecată și anunțul întrerupt", () => {
  const room = open(3, manual("ghiceste", "bomba", "lant"));
  begin(room);
  for (const id of ["p2", "p3"]) setOffline(room, id, clock);
  clock = room.deadline;
  tick(room, clock);
  assert.deepEqual([room.phase, room.deadline], ["party", null], "nu pornește un joc de unul singur");
  assert.deepEqual(join(room, token(2), "J2", clock + 5000), { id: "p2" });
  assert.equal(room.deadline, clock + 5000 + PARTY.intro);
  join(room, token(3), "J3", clock + 5000);
  launch(room);
  setOffline(room, "p1", clock);
  tick(room, clock + 31_000);
  assert.equal(room.host, "p2");
  join(room, token(1), "J1", clock + 32_000);
  play(room, { p1: 1 });
  assert.equal(room.party.run.games[0].points.p1, 3, "reconectarea nu e abandon");
  assert.ok(say(room, "p1", { t: "start" }, clock).error);
  assert.equal(say(room, "p2", { t: "start" }, clock)?.error, undefined);
  launch(room);
  play(room);
  say(room, "p2", { t: "end" }, clock);
  assert.deepEqual([room.party.run.over, room.party.run.schedule], [true, ["ghiceste", "bomba"]]);
  leave(room, "p1", clock); leave(room, "p2", clock); leave(room, "p3", clock);
  assert.deepEqual([room.phase, room.party.run], ["lobby", null]);
});

test("Party: votul e secret, alege dintre jocuri nejucate, iar jocul nepotrivit e înlocuit", () => {
  const room = open(3, { pick: "vote", count: 4, length: "rapid", games: ["telepatie", "bomba", "lant", "ghiceste"] });
  begin(room);
  const { run } = room.party;
  assert.deepEqual([room.phase, run.schedule, run.options.length], ["party", [null, null, null, null], 3]);
  const [a, b] = run.options;
  say(room, "p1", { t: "pick", mode: a }, clock);
  say(room, "p2", { t: "pick", mode: b }, clock);
  say(room, "p3", { t: "pick", mode: b }, clock);
  say(room, "p3", { t: "pick", mode: "classic" }, clock);
  const seen = publicState(room, clock).party.run;
  assert.deepEqual([seen.picked, seen.choice, seen.picks, privateState(room, "p2").picked], [["p1", "p2", "p3"], null, undefined, b]);
  for (const id of ["p1", "p2", "p3"]) say(room, id, { t: "ready" }, clock);
  assert.equal(run.schedule[0], b);
  assert.deepEqual(run.choice.counts.reduce((x, y) => x + y), 3);
  launch(room);
  play(room);
  leave(room, "p3", clock);
  while (!run.over) {
    say(room, "p1", { t: "start" }, clock);
    if (run.over || !room.deadline) continue;
    launch(room);
    play(room);
  }
  assert.equal(new Set(run.games.map((g) => g.mode)).size, run.games.length);
  assert.ok(run.games.slice(1).every((g) => g.mode !== "telepatie"));
});

test("Party: un joc de eliminare la care nu răspunde nimeni se oprește la limita de timp", () => {
  for (const mode of ["supravietuire", "ultimul"]) {
    const room = open(3, manual(mode, "bomba", "fulger"));
    begin(room);
    launch(room);
    const since = clock;
    play(room);
    assert.ok(clock - since >= 4 * 60_000 && clock - since < 5 * 60_000);
    assert.deepEqual(room.party.run.games[0].points, { p1: 2, p2: 2, p3: 2 });
  }
});

test("Party: la întâmplare, fără repetări, cu toată lista din prima clipă", () => {
  const room = open(4, { pick: "random", count: 12 });
  begin(room);
  assert.deepEqual([...publicState(room, clock).party.run.schedule].sort(), [...MODES].sort());
});
