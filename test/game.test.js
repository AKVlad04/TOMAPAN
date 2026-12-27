import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { command, createRoom, join, leave, publicState, setOffline, tick } from "../src/game.js";
import { pickLetter, scoreRound } from "../src/scoring.js";
import { check } from "../src/validation.js";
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
