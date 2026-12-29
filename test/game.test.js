import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REVEAL_MS, command, createRoom, join, leave, publicState, reportOf, setOffline, tick } from "../src/game.js";
import { NOBODY, hashPassword, verifyPassword } from "../src/password.js";
import { pickLetter, scoreRound } from "../src/scoring.js";
import { check } from "../src/validation.js";
import { saveReport } from "../src/reports.js";
import { database } from "./database.js";
import { revealMs, stopRule } from "../public/shared/rules.js";
import { GAMES, playable } from "../public/shared/games.js";
import { ENGINES } from "../src/games/index.js";

const token = (n) => String(n).padStart(20, "x");
const seven = (v) => Object.fromEntries(["tari", "orase", "munti", "ape", "plante", "animale", "nume"].map((c) => [c, v]));

/** Cameră cu n jucători, cu runda pornită la momentul 10_000. */
function playing(n, settings = {}) {
  const room = createRoom("ABCDEF", 0);
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0);
  command(room, "p1", { t: "settings", seq: 0, settings }, 0);
  command(room, "p1", { t: "start", seq: 0 }, 1000);
  tick(room, 10_000 - REVEAL_MS);
  assert.equal(room.phase, "playing");
  return room;
}

test("punctaj 20 / 10 / 5 / 0", () => {
  const round = (answers) => scoreRound({ letter: "A", categories: ["tari"], answers }).totals;
  assert.deepEqual(round({ a: { tari: "Austria" }, b: { tari: "Atlantida" }, c: {} }), { a: 20, b: 0, c: 0 });
  assert.deepEqual(round({ a: { tari: "Austria" }, b: { tari: " AUSTRIA" }, c: { tari: "Albania" } }), { a: 5, b: 5, c: 10 });
  assert.deepEqual(round({ a: { tari: "Brazilia" } }), { a: 0 });
});

test("aliasurile aceleiași entități sunt același răspuns", () => {
  const same = (category, letter, ...values) => {
    const ids = values.map((v) => {
      const c = check(category, letter, v);
      assert.equal(c.status, "valid", v);
      return c.id;
    });
    assert.equal(new Set(ids).size, 1, values.join(" / "));
  };
  same("orase", "C", "Cluj", "Cluj-Napoca", "Cluj Napoca", "CLUJNAPOCA");
  same("orase", "T", "Târgu Mureș", "Tîrgu Mureș", "targu mures");
  same("ape", "D", "Dunăre", "Dunărea", "Fluviul Dunărea", "Danube");
  same("tari", "S", "SUA", "Statele Unite ale Americii", "Statele Unite");
  same("munti", "B", "Bucegi", "Munții Bucegi", "Muntii Bucegi", "bucegii");
  same("plante", "G", "Ghiocel", "Ghiocei", "Ghiocelul", "Ghioceii");
  same("animale", "C", "Câine", "Câinele", "Câini", "Câinii");
  same("animale", "V", "Vulpe", "Vulpea", "Vulpi", "Vulpile");
  same("nume", "A", "Ana-Maria", "Ana Maria", "Anamaria");
  const score = scoreRound({ letter: "D", categories: ["ape"], answers: { a: { ape: "Dunăre" }, b: { ape: "Dunarea" }, c: { ape: "Don" } } });
  assert.deepEqual(score.totals, { a: 5, b: 5, c: 10 });
});

test("prefixele generice nu dau inițiala; componentele numelui propriu rămân", () => {
  const status = (category, letter, value) => check(category, letter, value).status;
  for (const [category, right, wrong, value] of [
    ["ape", "N", "M", "Marea Neagră"], ["munti", "B", "M", "Munții Bucegi"],
    ["ape", "S", "L", "Lacul Snagov"], ["ape", "A", "O", "Oceanul Atlantic"],
  ]) {
    assert.equal(status(category, right, value), "valid", value);
    assert.equal(status(category, wrong, value), "invalid", value);
  }
  assert.equal(status("ape", "L", "Lacul"), "invalid");
  assert.equal(status("munti", "P", "Piatra Craiului"), "valid");
  assert.equal(status("munti", "M", "Mont Blanc"), "valid");
  assert.equal(status("munti", "V", "Vârful cu Dor"), "valid");
  assert.equal(status("orase", "B", "Baia Mare"), "valid");
  assert.equal(status("tari", "T", "Țara Galilor"), "valid");
  for (const c of ["Anglia:A", "Scoția:S", "Irlanda de Nord:I", "Kosovo:K", "Taiwan:T"]) assert.equal(status("tari", ...c.split(":").reverse()), "valid", c);
  assert.notEqual(check("tari", "I", "Irlanda de Nord").id, check("tari", "I", "Irlanda").id);
});

test("greșeli mici: corectate doar când sunt neambigue și nu la răspunsuri scurte", () => {
  const elephant = check("animale", "E", "Elefamt");
  assert.deepEqual([elephant.status, elephant.name], ["corrected", "Elefant"]);
  assert.equal(elephant.id, check("animale", "E", "elefant").id);
  assert.equal(check("tari", "F", "Frantza").status, "corrected");
  assert.equal(check("animale", "L", "Lelefant").status, "unknown"); // inițiala nu se corectează
  assert.equal(check("animale", "U", "Urz").status, "unknown");
  assert.equal(check("ape", "S", "Sahara").status, "unknown");
  assert.equal(check("nume", "M", "Marim").status, "unknown");
  assert.equal(check("tari", "A", "!!!").status, "invalid");
  assert.equal(check("tari", "A", "  ").status, "empty");
});

test("răspunsurile necunoscute au id stabil și pot fi acceptate pentru partida curentă", () => {
  const { status, id } = check("animale", "Z", "Zburătoarea Xyz");
  assert.equal(status, "unknown");
  const round = { letter: "Z", categories: ["animale"], answers: { a: { animale: "zburatoarea-xyz" }, b: {} } };
  assert.equal(scoreRound(round).totals.a, 0);
  assert.equal(scoreRound({ ...round, accepted: { animale: [id] } }).totals.a, 20);
});

test("răspunsurile uzuale din auditul M0 sunt acceptate", () => {
  const { uzuale } = JSON.parse(readFileSync(new URL("./m0-answers.json", import.meta.url)));
  const rejected = Object.entries(uzuale).flatMap(([cat, list]) => list.filter((v) => {
    const { status } = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => check(cat === "tariAlt" ? "tari" : cat, l, v)).find((c) => c.status !== "invalid");
    return status === "unknown";
  }));
  assert.deepEqual(rejected, []);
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
  room.reveal = null;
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

/** Rundă terminată la litera Z, cu răspunsurile date doar la animale. */
function scored(answers, settings = {}) {
  const room = playing(answers.length, { grace: 0, ...settings });
  room.letter = "Z";
  answers.forEach((animale, i) => command(room, `p${i + 1}`, { t: "answers", seq: 1, answers: { animale } }, 11_000));
  tick(room, 80_000);
  tick(room, 90_000);
  assert.equal(room.phase, "results");
  room.reveal = null; // prezentarea are testul ei
  return room;
}
const scores = (room) => room.players.map((p) => p.score);
const contest = (room, by, answerOf, now = 100_000) =>
  command(room, by, { t: "contest", seq: 1, cat: "animale", id: room.results.cells.animale[answerOf].id }, now);
const vote = (room, by, accept, now = 101_000) =>
  command(room, by, { t: "vote", seq: 1, n: publicState(room, now).vote?.n, accept }, now);

test("contestație acceptată: se aplică echivalentelor, recalculează o singură dată, rămâne valabilă și devine propunere", () => {
  const room = scored(["Zebră", "Zgribulici", "ZGRIBULICI", ""]);
  assert.deepEqual(scores(room), [20, 0, 0, 0]);
  contest(room, "p2", "p2");
  contest(room, "p1", "p3"); // același răspuns canonic
  assert.equal(room.contests.length, 1);
  vote(room, "p3", true); // autor: nu votează
  vote(room, "p1", true);
  vote(room, "p1", false); // al doilea vot nu contează
  assert.ok(!JSON.stringify(publicState(room, 0)).includes("ballots"));
  assert.equal(room.contests[0].result, null);
  vote(room, "p4", true);
  assert.deepEqual(room.contests[0].result, { yes: 2, no: 0 });
  assert.deepEqual(scores(room), [10, 5, 5, 0]);
  assert.deepEqual(room.standings.map((s) => s.score), [10, 5, 5, 0]);
  assert.deepEqual(room.accepted.animale, ["zgribulici"]);
  assert.deepEqual(room.proposals, [{ category: "animale", id: "zgribulici", name: "Zgribulici", voted: true, game: room.game.id, n: 1, forms: ["Zgribulici", "ZGRIBULICI"] }]);
  contest(room, "p1", "p2");
  assert.equal(room.contests.length, 1);
});

test("contestație respinsă: o corectură automată pierde punctele, celălalt urcă la 20", () => {
  const room = scored(["Zebbra", "Zimbru", ""]);
  assert.deepEqual(scores(room), [10, 10, 0]);
  contest(room, "p3", "p1");
  vote(room, "p2", false);
  vote(room, "p3", false);
  assert.deepEqual(scores(room), [0, 20, 0]);
  assert.deepEqual(room.proposals, []);
});

test("ce vine din dicționar nu poate fi contestat, nici ca alias sau fără diacritice; la fel golul și inițiala greșită", () => {
  const room = scored(["Zebră", "ZEBRE", "Leu", "", "Zgribulici"]);
  const before = scores(room);
  for (const of of ["p1", "p2", "p3"]) assert.ok(contest(room, "p5", of).error, of);
  contest(room, "p5", "p4");
  assert.deepEqual([room.contests, scores(room)], [[], before]);

  // Acceptat de jucători într-o rundă trecută nu înseamnă confirmat de dicționar.
  room.results.cells.animale.p5 = { value: "Zgribulici", ...check("animale", "Z", "Zgribulici", ["zgribulici"]) };
  assert.equal(room.results.cells.animale.p5.status, "valid");
  contest(room, "p1", "p5");
  assert.equal(room.contests.length, 1);
});

test("respingerea unei corecturi nu atinge același răspuns scris corect, iar autorul lui votează", () => {
  const room = scored(["Zebră", "Zebbra", "Zzebra"]);
  assert.deepEqual(scores(room), [5, 5, 5]);
  contest(room, "p1", "p2");
  assert.deepEqual(publicState(room, 0).vote.voters, ["p1"]);
  vote(room, "p1", false);
  assert.deepEqual(scores(room), [20, 0, 0]);
});

test("raportarea: doar pentru dicționar, o singură dată de jucător, fără efect asupra camerei", async () => {
  const db = database("ana"), room = scored(["Zebre", "Zebbra", "Zgribulici"]);
  room.players[1].user = "ana";
  const report = (by, more) => reportOf(room, by, { seq: 1, cat: "animale", of: "p1", reason: "alias", ...more }, 100_000);
  const before = structuredClone(room);
  for (const bad of [{ of: "p2" }, { of: "p3" }, { of: "p9" }, { cat: "__proto__" }, { reason: "toString" }, { seq: 0 }, { reason: "other", note: "x".repeat(201) }, { note: {} }]) assert.equal(report("p2", bad), null);
  assert.equal(await saveReport(db, report("p2"), 1), "saved");
  assert.equal(await saveReport(db, report("p2", { reason: "other" }), 2), "known");
  assert.equal(await saveReport(db, report("p3", { reason: "other", note: `  e\n${"x".repeat(190)} ` }), 3), "saved");
  assert.equal(report("p3", { note: "doar la „Alt motiv”" }).note, null);
  assert.deepEqual(room, before);
  const [first, second] = (await db.prepare("SELECT * FROM answer_reports ORDER BY created_at").all()).results;
  assert.deepEqual({ ...first }, { cat: "animale", key: "zebra", written: "zebre", reporter: "ana", reason: "alias", note: null, letter: "Z", value: "Zebre", name: "Zebră", created_at: 1, status: "nou" });
  assert.equal(second.note, `e ${"x".repeat(190)}`);
  assert.match(second.reporter, /^guest:[0-9a-f]{64}$/);
});

test("egalitate, zero voturi și zero eligibili păstrează verdictul; contestațiile se votează pe rând", () => {
  const room = scored(["Zebbra", "Zgribulici", ""]);
  contest(room, "p1", "p1");
  contest(room, "p1", "p2", 100_500);
  assert.equal(publicState(room, 0).vote.n, 0);
  vote(room, "p2", true);
  vote(room, "p3", false);
  assert.deepEqual([room.contests[0].result, publicState(room, 0).vote.n], [{ yes: 1, no: 1 }, 1]);
  assert.ok(command(room, "p1", { t: "start", seq: 1 }, 102_000).error);
  assert.ok(command(room, "p1", { t: "end", seq: 1 }, 102_000).error);
  tick(room, 115_999);
  assert.equal(room.contests[1].result, null);
  tick(room, 116_000);
  assert.deepEqual(room.contests[1].result, { yes: 0, no: 0 });
  assert.deepEqual(scores(room), [20, 0, 0]);

  const all = scored(["Zebbra", "zzebra"]);
  contest(all, "p1", "p2");
  assert.deepEqual(all.contests[0].result, { yes: 0, no: 0 });
  assert.deepEqual(scores(all), [5, 5]);
});

test("spectatorii nu contestă și nu votează; la plecarea ultimului votant votul se încheie", () => {
  const room = scored(["Zebră", "Zgribulici", ""]);
  const { id } = join(room, token(9), "Spectator", 95_000);
  assert.ok(contest(room, id, "p1").error);
  contest(room, "p1", "p2");
  vote(room, id, false);
  assert.deepEqual(room.ballots, {});
  vote(room, "p1", true);
  leave(room, "p3", 102_000);
  assert.deepEqual(room.contests[0].result, { yes: 1, no: 0 });
  assert.equal(room.players[1].score, 10);
});

test("Gata: pornește când sunt toți, iar ultima rundă duce la podium doar după contestații", () => {
  const ready = (room, id, now = 120_000) => command(room, id, { t: "ready", seq: 1 }, now);
  const room = scored(["Zebră", "Zgribulici"]);
  ready(room, "p1");
  contest(room, "p1", "p2", 120_000);
  assert.ok(ready(room, "p2").error);
  vote(room, "p1", false, 121_000);
  ready(room, "p1");
  assert.equal(room.phase, "results"); // contestația a anulat „Gata” de dinainte
  ready(room, "p2");
  assert.deepEqual([room.phase, room.round, room.contests], ["starting", 2, []]);

  const last = scored(["Zebră", "Zgribulici"]);
  last.settings.rounds = 1;
  contest(last, "p2", "p2", 120_000);
  ready(last, "p1");
  assert.equal(last.phase, "results");
  vote(last, "p1", true, 121_000);
  ready(last, "p1");
  setOffline(last, "p2", 122_000);
  tick(last, 151_999);
  assert.equal(last.phase, "results"); // un deconectat e așteptat 30 s
  tick(last, 152_000);
  assert.deepEqual([last.phase, scores(last)], ["finished", [10, 10]]);
});

test("starea publică nu conține răspunsuri, tokenuri sau litera înainte de start", () => {
  const room = playing(2);
  command(room, "p2", { t: "answers", seq: 1, answers: { tari: "SecretulMeu" } }, 11_000);
  const json = JSON.stringify(publicState(room, 11_000));
  assert.ok(!json.includes("SecretulMeu") && !json.includes(token(1)));
  room.phase = "starting";
  assert.equal(publicState(room, 0).letter, null);
});

test("personaje distincte, păstrate la reconectare, revanșă și revenire", () => {
  const room = createRoom("ABCDEF", 0);
  for (let i = 1; i <= 10; i++) join(room, token(i), `J${i}`, 0);
  const chars = () => Object.fromEntries(publicState(room, 0).players.map((p) => [p.id, p.char]));
  const first = chars();
  assert.equal(new Set(Object.values(first)).size, 10);
  setOffline(room, "p4", 1);
  join(room, token(4), "J4", 2);
  assert.deepEqual(chars(), first);

  // Cel plecat cu puncte își regăsește personajul, dacă nu l-a luat altcineva între timp.
  room.players[3].score = 5;
  leave(room, "p4", 3);
  join(room, token(4), "J4", 4);
  assert.deepEqual(chars(), first);
  leave(room, "p4", 5);
  join(room, token(11), "J11", 6);
  leave(room, "p1", 7);
  join(room, token(4), "J4", 8);
  assert.equal(new Set(Object.values(chars())).size, 10);
});

test("ordinea prezentării: ultima modificare reală a răspunsului, golii la urmă, fără efect la retrimitere", () => {
  const room = playing(4, { grace: 0 });
  const save = (id, tari, now, at, extra) => command(room, id, { t: "answers", seq: 1, answers: { tari }, at: at && { tari: at }, ...extra }, now);
  room.letter = "M";
  save("p1", "Mali", 12_000);
  save("p2", "Malta", 13_000, 2800); // telefonul a înregistrat tasta cu 200 ms mai devreme
  save("p3", "Mexic", 14_000);
  save("p1", "Mexic", 15_000, 1); // nu poate fi înainte de salvarea precedentă
  save("p3", " mexic ", 20_000, 9_900); // același răspuns: timpul rămâne
  tick(room, 80_000);
  for (const [id, v] of [["p1", "Mexic"], ["p2", "Malta"], ["p3", "Mexic"], ["p4", ""]]) save(id, v, 80_100, undefined, { final: true });
  assert.deepEqual(room.results.order.tari, ["p1", "p2", "p3", "p4"]);
  assert.deepEqual(room.results.order.tari.map((id) => room.results.cells.tari[id].ms), [2000, 2800, 4000, null]);
});

test("prezentarea: pe rând, la decizia gazdei, contestații doar după categoria completă și fără vot în curs", () => {
  const room = playing(3, { grace: 0 });
  room.letter = "M";
  ["Mexic", "Mzzzx", ""].forEach((tari, i) => command(room, `p${i + 1}`, { t: "answers", seq: 1, answers: { tari } }, 11_000));
  tick(room, 80_000);
  tick(room, 90_000);
  const { at, bonus } = room.reveal, end = at + revealMs(3, true); // „Mexic” e singurul corect
  assert.equal(bonus, true);
  const next = (id, i, now) => command(room, id, { t: "next", seq: 1, i }, now);
  const contest = (cat, answer, now) => command(room, "p1", { t: "contest", seq: 1, cat, id: answer }, now);
  const id = room.results.cells.tari.p2.id;
  next("p1", 0, end - 1);
  assert.ok(contest("tari", id, end - 1).error);
  assert.ok(next("p2", 0, end).error); // doar gazda
  for (const t of ["ready", "start", "end"]) command(room, "p1", { t, seq: 1 }, end);
  assert.deepEqual([room.phase, room.ready, room.reveal.i, room.contests], ["results", [], 0, []]);
  contest("tari", id, end);
  assert.ok(next("p1", 0, end + 1).error);
  command(room, "p1", { t: "vote", seq: 1, n: 0, accept: true }, end + 2);
  command(room, "p3", { t: "vote", seq: 1, n: 0, accept: true }, end + 3);
  assert.equal(room.results.cells.tari.p2.points, 10);
  next("p1", 0, end + 10);
  next("p1", 0, end + 11); // apăsare dublă
  assert.equal(publicState(room, end + 12).reveal.i, 1);
  for (let i = 1; i < 7; i++) next("p1", i, room.reveal.at + revealMs(3));
  assert.equal(room.reveal, null);
  command(room, "p1", { t: "ready", seq: 1 }, end + 200_000);
  assert.deepEqual(room.ready, ["p1"]);
});

test("personajul preferat se respectă dacă e liber; în lobby se poate schimba cu unul neocupat", () => {
  const room = createRoom("ABCDEF", 0);
  join(room, token(1), "A", 0, { char: 7 });
  join(room, token(2), "B", 0, { char: 7 });
  join(room, token(3), "C", 0, { char: "<b>" });
  const chars = () => room.players.map((p) => p.char);
  assert.deepEqual(chars(), [7, 0, 1]);
  const look = (char) => command(room, "p2", { t: "look", seq: 0, look: { char } }, 1);
  assert.ok(look(7).error);
  for (const bad of [-1, 18, 1.5, "3"]) look(bad);
  assert.deepEqual(chars(), [7, 0, 1]);
  look(17);
  assert.deepEqual(chars(), [7, 17, 1]);
});

test("jocul se alege din lobby, doar de gazdă și doar dintre cele jucabile", () => {
  const room = createRoom("ABCDEF", 0, null), say = (id, msg, now = 1) => command(room, id, { seq: room.seq, ...msg }, now);
  join(room, token(1), "A", 0);
  join(room, token(2), "B", 0);
  assert.equal(publicState(room, 0).mode, null);
  assert.ok(say("p1", { t: "start" }).error);
  for (const mode of ["telepatie", "zilnic", "toString", null, 3]) assert.ok(say("p1", { t: "mode", mode }).error, String(mode));
  assert.ok(say("p2", { t: "mode", mode: "classic" }).error);
  assert.deepEqual([room.mode, room.phase], [null, "lobby"]);
  say("p1", { t: "mode", mode: "classic" });
  say("p1", { t: "settings", settings: { rounds: 3 } });
  say("p1", { t: "mode", mode: "classic" }); // același joc: regulile alese rămân
  assert.deepEqual([publicState(room, 1).mode, room.settings.rounds], ["classic", 3]);
  say("p1", { t: "start" });
  assert.equal(room.phase, "starting");
  assert.ok(say("p1", { t: "mode", mode: "classic" }).error);
  for (const id of ["p1", "p2"]) leave(room, id, 2);
  assert.deepEqual([room.phase, room.mode], ["lobby", "classic"]);
});

test("niciun joc din catalog fără motor nu trece drept jucabil", () => {
  assert.deepEqual(Object.keys(GAMES).filter(playable), Object.keys(ENGINES));
});

test("parola: hash cu salt diferit, verificare corectă, username inexistent", async () => {
  const [a, b] = await Promise.all([hashPassword("parolă bună 1"), hashPassword("parolă bună 1")]);
  assert.notEqual(a, b);
  assert.ok(!a.includes("parol"));
  assert.equal(await verifyPassword("parola\u0306 bună 1", a), true); // ă scris din două caractere
  assert.equal(await verifyPassword("parolă bună 2", a), false);
  assert.equal(await verifyPassword("", NOBODY), false);
});

test("contul rămâne în cameră; ceilalți primesc doar ID-ul lui, pentru profil", () => {
  const room = createRoom("ABCDEF", 0);
  join(room, token(1), "Vlad", 0, { char: 3 }, "id-permanent");
  join(room, token(2), "Invitat", 0);
  assert.deepEqual(room.players.map((p) => p.user), ["id-permanent", null]);
  assert.deepEqual(publicState(room, 0).players.map((p) => p.user), ["id-permanent", null]);
});
