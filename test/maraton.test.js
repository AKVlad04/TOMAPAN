// Maraton M8.2: votul secret al categoriei, cele trei feluri de validare, propunerile, dicționarul din D1 și protecția numelor.
import test from "node:test";
import assert from "node:assert/strict";
import { command, createRoom, join, leave, privateState, publicState, setOffline, tick } from "../src/game.js";
import { isOfficial, nameKey, nameRefusal } from "../src/names.js";
import { WORDS, readWords, saveProposals } from "../src/words.js";
import { checkFree } from "../src/validation.js";
import { DOMAINS, LIBRARY } from "../public/shared/categories.js";
import { CHOICE } from "../public/shared/rules.js";
import { database } from "./database.js";

const token = (n) => String(n).padStart(20, "x");
const say = (room, id, msg, now) => command(room, id, { seq: room.seq, ...msg }, now);
function open(n, settings = {}) {
  const room = createRoom("ABCDEF", 0, "maraton");
  for (let i = 1; i <= n; i++) join(room, token(i), `J${i}`, 0);
  say(room, "p1", { t: "settings", settings: { rounds: 5, ...settings } }, 0);
  return room;
}
const pick = (room, id, i, now = 2000, n = room.rerolls) => say(room, id, { t: "pick", i, n }, now);
const domainOf = (id) => LIBRARY.find((c) => c.id === id).domain;
/** O rundă la categoria `cat`, până la rezultate. */
function round(room, cat, words) {
  say(room, "p1", { t: "start" }, 1000);
  room.options[0] = cat;
  for (const p of room.players) pick(room, p.id, 0);
  for (const [id, list] of Object.entries(words)) say(room, id, { t: "answers", from: 0, words: list }, room.startedAt + 100);
  tick(room, room.deadline);
  tick(room, room.deadline);
  assert.equal(room.phase, "results");
  return room.results.cells[cat];
}

test("catalogul: 100 de categorii, fiecare cu domeniu, fel și destule răspunsuri", () => {
  assert.equal(LIBRARY.length, 100);
  assert.equal(new Set(LIBRARY.map((c) => c.id)).size, 100);
  for (const c of LIBRARY) assert.ok(DOMAINS[c.domain] && ["inchisa", "extinsa", "deschisa"].includes(c.kind) && c.label && c.one && c.art, c.id);
});

test("votul: trei categorii din domenii diferite, secret, se poate schimba, se încheie când au votat toți", () => {
  const room = open(3);
  say(room, "p1", { t: "start" }, 1000);
  assert.equal(room.phase, "choosing");
  assert.equal(new Set(room.options.map(domainOf)).size, 3);
  pick(room, "p1", 0);
  pick(room, "p1", 2);
  pick(room, "p2", 2);
  const seen = publicState(room, 2000);
  assert.deepEqual([seen.chosen, seen.choice, seen.categories, "picks" in seen], [["p1", "p2"], null, [], false]);
  assert.equal(privateState(room, "p1").pick, 2);
  pick(room, "p3", 9);
  pick(room, "p3", "x");
  pick(room, "p3", 0, 2000, 5); // vot pentru o propunere care nu mai e pe ecran
  assert.equal(room.phase, "choosing");
  const [, , winner] = room.options;
  pick(room, "p3", 1, 3000);
  assert.deepEqual([room.phase, room.categories, room.choice], ["playing", [winner], { counts: [0, 1, 2], winner, tie: false }]);
  assert.equal(room.startedAt, 3000 + CHOICE.show + CHOICE.ready);
});

test("votul: egalitatea se trage la sorți între câștigătoare; fără niciun vot, alege serverul la timp", () => {
  for (let i = 0; i < 12; i++) {
    const room = open(2);
    say(room, "p1", { t: "start" }, 1000);
    pick(room, "p1", 0);
    pick(room, "p2", 1);
    assert.ok(room.options.slice(0, 2).includes(room.categories[0]) && room.choice.tie);
  }
  const room = open(2);
  say(room, "p1", { t: "start" }, 1000);
  tick(room, 1000 + CHOICE.lead + CHOICE.ms - 1);
  assert.equal(room.phase, "choosing");
  tick(room, 1000 + CHOICE.lead + CHOICE.ms);
  assert.ok(room.phase === "playing" && room.options.includes(room.categories[0]));
});

test("„Altele”: majoritatea celor conectați aduce alte trei, de cel mult trei ori; cine pleacă nu ține votul în loc", () => {
  const room = open(3);
  say(room, "p1", { t: "start" }, 1000);
  const seen = [...room.options];
  pick(room, "p1", "altele");
  assert.equal(room.rerolls, 0);
  pick(room, "p2", "altele");
  assert.deepEqual([room.rerolls, room.phase, room.picks], [1, "choosing", {}]);
  assert.ok(!room.options.some((id) => seen.includes(id)));
  for (let i = 0; i < 2; i++) for (const id of ["p1", "p2"]) pick(room, id, "altele");
  assert.deepEqual([room.rerolls, publicState(room, 2000).more], [3, false]);
  pick(room, "p1", "altele"); // nu se mai poate
  assert.deepEqual(room.picks, {});
  pick(room, "p1", 0);
  pick(room, "p2", 0);
  setOffline(room, "p3", 2100);
  assert.equal(room.phase, "playing");
});

test("domeniile scoase de gazdă nu apar; o listă greșită sau care scoate tot e ignorată; categoriile jucate nu se repetă", () => {
  const keep = "gaming", without = Object.keys(DOMAINS).filter((d) => d !== keep), room = open(2, { without });
  for (const bad of [Object.keys(DOMAINS), ["x"], ["sport", "sport"], "sport", null]) say(room, "p1", { t: "settings", settings: { without: bad } }, 0);
  assert.deepEqual(room.settings.without, without);
  const played = [];
  for (let r = 0; r < 7; r++) { // toate cele șapte din gaming, apoi se poate continua
    say(room, "p1", { t: "start" }, 1000);
    assert.ok(room.options.length === 3 && room.options.every((id) => domainOf(id) === keep));
    const fresh = room.options.findIndex((id) => !played.includes(id));
    for (const p of room.players) pick(room, p.id, fresh);
    played.push(room.categories[0]);
    Object.assign(room, { phase: "lobby", round: 0 });
  }
  assert.equal(new Set(played).size, 7);
  say(room, "p1", { t: "start" }, 1000);
  assert.equal(room.options.length, 3);
});

test("cine intră în timpul votului joacă runda; cine pleacă nu mai contează", () => {
  const room = open(2);
  say(room, "p1", { t: "start" }, 1000);
  join(room, token(3), "J3", 1500);
  pick(room, "p1", 0);
  leave(room, "p2", 1700);
  pick(room, "p3", 0);
  assert.deepEqual([room.phase, Object.keys(room.answers)], ["playing", ["p1", "p3"]]);
});

test("fără literă; închisă și extinsă: necunoscutul ia 0 și trece doar prin vot; deschisă: trece provizoriu și poate cădea la vot", () => {
  for (const cat of ["capitale", "fotbalisti"]) {
    const room = open(3), cells = round(room, cat, { p1: ["Qwertyuiop"], p2: [cat === "capitale" ? "paris" : "Haaland"] });
    assert.deepEqual([cells.p1[0].status, cells.p1[0].points, cells.p2[0].status, cells.p2[0].points], ["unknown", 0, "valid", 10]);
  }
  const room = open(3), cells = round(room, "frigider", { p1: ["Tort de ziua mea", "Lapte"], p2: ["un tort de ziua mea", "laptele"], p3: ["Dragon congelat"] });
  assert.deepEqual([cells.p1[0].provisional, cells.p1[0].points, cells.p2[0].points, cells.p1[1].status, cells.p1[1].points], [true, 5, 5, "valid", 5]);
  room.reveal = null;
  const contest = (id, now) => say(room, "p1", { t: "contest", cat: "frigider", id }, now);
  assert.ok(contest(cells.p1[1].id, 1e6).error); // confirmat de dicționar: protejat
  contest(cells.p3[0].id, 1e6);
  for (const id of ["p1", "p2"]) say(room, id, { t: "vote", n: 0, accept: false }, 1e6 + 10);
  assert.deepEqual(room.players.map((p) => p.score), [10, 10, 0]);
  for (const p of room.players) say(room, p.id, { t: "ready" }, 1e6 + 100);
  assert.deepEqual(room.proposals.map(({ id, voted, forms }) => [id, voted, forms]), [["tortdeziuamea", false, ["Tort de ziua mea", "un tort de ziua mea"]]]);
});

test("nume de familie: cel cunoscut e acceptat, cel ambiguu rămâne necunoscut; aliasurile dau aceeași entitate", () => {
  const id = (cat, v) => { const c = checkFree(cat, v); return `${c.status} ${c.id}`; };
  for (const [cat, a, b] of [["fotbalisti", "Messi", "Lionel Messi"], ["fotbalisti", "Ronaldo", "CR7"], ["capitale", "Kiev", "kyiv"], ["filme", "Nașul", "The Godfather"], ["rauri", "Oltul", "râul Olt"], ["modele-auto", "Golf", "Volkswagen Golf"], ["pasari", "vrăbii", "Vrabie"]]) assert.ok(id(cat, a) === id(cat, b) && id(cat, a).startsWith("valid"), `${cat}: ${id(cat, a)} / ${id(cat, b)}`);
  assert.equal(checkFree("fotbalisti", "Silva").status, "unknown");
  assert.deepEqual([checkFree("sporturi", "  ").status, checkFree("sporturi", "?").status, checkFree("capitale", "Bucuresty").status], ["empty", "invalid", "corrected"]);
});

test("un cuvânt aprobat în D1 e recunoscut în runda următoare; unul dezactivat, nu; propunerile se numără o dată pe partidă", async () => {
  const db = database(), list = [{ category: "capitale", id: "atlantis", name: "Atlantis", voted: true, game: "g1", n: 1, forms: ["Atlantis", "atlantis"] }];
  await saveProposals(db, list, 1);
  await saveProposals(db, list, 2); // reîncercare după un răspuns pierdut
  await saveProposals(db, [{ ...list[0], game: "g2", voted: false, forms: ["ATLANTIS"] }], 3);
  const { seen, games, voted, status } = await db.prepare("SELECT * FROM proposals").first();
  assert.deepEqual([seen, games, voted, status], [3, 2, 1, "nou"]);

  const room = open(2);
  room[WORDS] = await readWords(db, ["capitale"]);
  assert.equal(round(room, "capitale", { p1: ["Atlantis"] }).p1[0].status, "unknown");
  await db.batch([
    db.prepare("INSERT INTO words VALUES ('capitale', 'atlantis', 'Atlantis', '[\"Orașul scufundat\"]', 1, 'propunere', 5)"),
    db.prepare("INSERT INTO words VALUES ('capitale', 'paris', 'Paris', '[]', 0, 'baza', 5)"),
    db.prepare("UPDATE dictionary SET version = version + 1"),
  ]);
  const again = open(2);
  again[WORDS] = await readWords(db, ["capitale"]);
  const { p1, p2 } = round(again, "capitale", { p1: ["atlantis", "Paris"], p2: ["orasul scufundat", "Roma"] });
  assert.deepEqual([p1[0].status, p1[0].id === p2[0].id, p1[1].status, p2[1].status], ["valid", true, "unknown", "valid"]);
  assert.ok(!JSON.stringify(again).includes("aliases")); // dicționarul nu intră în starea camerei
});

test("numele: username-urile sunt ale conturilor lor, cele oficiale sunt rezervate, în cameră nu se repetă; reconectarea merge", async () => {
  const db = database("vlad", "ana");
  for (const n of ["Vlad", " V L A D", "@vlad", "Vlăd", "ＶＬＡＤ", "vlаd"]) assert.match(await nameRefusal(db, n, null, "vlad"), /username-ul unui cont/, n);
  assert.equal(await nameRefusal(db, "Vlad", "vlad", "vlad"), null);
  assert.match(await nameRefusal(db, "vlad", "ana", "vlad"), /altui cont/);
  assert.equal(await nameRefusal(db, "Vladimir", null, "vlad"), null);
  for (const n of ["Admin", "ADMINISTRATOR", "System", "tomapan", "T0MAPAN", "Admin 1", "TOMAPAN Oficial", "Аdmin"]) assert.ok(isOfficial(n), n);
  for (const n of ["Tom", "Adminescu", "Mădălin", "Sistematic"]) assert.ok(!isOfficial(n), n);
  assert.match(await nameRefusal(db, "Admin", null, undefined), /rezervat/);
  assert.equal(await nameRefusal(db, "TOMAPAN", "vlad", "vlad"), null);
  assert.equal(nameKey("Ana Maria"), nameKey(" ana  MARIA "));

  const room = createRoom("ABCDEF", 0);
  const first = join(room, token(1), "Ana Maria", 0), again = join(room, token(2), "anamaria", 0);
  assert.match(again.error, /deja cineva/);
  assert.equal(room.players.length, 1);
  setOffline(room, first.id, 1);
  assert.deepEqual(join(room, token(1), "Ana Maria", 2), first);
  // Contul își reia locul și de pe alt telefon.
  const seat = join(room, token(3), "Dan", 3, undefined, "dan");
  assert.deepEqual(join(room, token(4), "Dan", 4, undefined, "dan"), seat);
});
