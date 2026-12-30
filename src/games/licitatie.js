// Licitația: ofertele merg pe rând, ultimul rămas trebuie să dea câte răspunsuri a promis, iar ceilalți prezic dacă reușește.
// Etapele rundei, în faza „playing”: oferte → adjudecat (ciocănelul) → preziceri → proba.
import { AUCTION } from "../../public/shared/knockout.js";
import { online } from "../seats.js";
import { baseOf } from "../validation.js";
import { WORDS, extraOf } from "../words.js";
import { random } from "./ballot.js";
import { after, enroll, knockout, newRound, record, settle, taken, use } from "./knockout.js";

const LATE_MS = 350;
const SOLD_MS = 3400, READY_MS = 3600; // ciocănelul; cât se pregătește licitantul
const NONE_MS = 2800, LEFT_MS = 3000, RESULT_MS = 9000;
const DRY = 3; // după atâtea categorii la rând fără nicio ofertă runda se încheie, ca o cameră adormită să nu joace la nesfârșit

/** Câte răspunsuri diferite există: nu se poate promite mai mult. */
function capOf(room, cat) {
  const found = new Set(extraOf(room[WORDS], cat)?.own);
  for (const [, text] of baseOf(cat)) for (const line of text.split("\n")) {
    if (found.size >= AUCTION.most) return AUCTION.most;
    found.add(line.split("|", 2)[1]);
  }
  return Math.min(found.size, AUCTION.most);
}

/** O etapă nouă: ce se vede pe ceas (`limit`) și când se termină. */
const stage = (room, name, from, limit, ms = limit + LATE_MS) => { Object.assign(room, { stage: name, startedAt: from, limit, deadline: from + ms }); };

// ---------- ofertele ----------

/** Următoarea ofertă, adjudecarea sau, dacă n-a vrut nimeni, altă categorie. */
function step(room, now) {
  const { running, bidder } = room;
  if (!running.length) return none(room, now);
  if (bidder && (running.length === 1 || room.bid >= room.cap)) { room.turn = null; return stage(room, "adjudecat", now, 0, SOLD_MS); }
  room.turn = after(room, running, room.turn);
  stage(room, "oferte", now, AUCTION.turn);
}
function pass(room, id, now) {
  room.running = room.running.filter((x) => x !== id);
  step(room, now);
}
function none(room, now) {
  const over = ++room.dry >= DRY;
  settle(room, now, { kind: "nimeni", over, out: [] }, NONE_MS);
  if (over) return ended(room);
  room.game.rounds.pop(); // aceeași rundă, cu altă categorie
  for (const id of room.alive) room.game.players[id].rounds--;
}
const ended = (room) => { room.done++; room.dry = 0; };

// ---------- prezicerile și proba ----------

const guessers = (room) => room.alive.filter((id) => id !== room.bidder);
/** Proba începe când au prezis toți cei conectați sau a trecut timpul. */
const trial = (room, now) => stage(room, "proba", now + READY_MS, AUCTION.ms);
const allGuessed = (room) => online(room).every((p) => p.id in room.guesses || !guessers(room).includes(p.id));

function close(room, now, ok) {
  const { bidder, bid, guesses, game, round } = room, [cat] = room.categories, gain = { [bidder]: ok ? bid * AUCTION.win : -bid * AUCTION.lose };
  const row = (id, i, value, status, points) => game.answers.push([id, round, cat, i, value, null, null, status, points, points, 0, null, 0]);
  if (ok) for (const a of game.answers) { if (a[0] === bidder && a[1] === round) a[8] = a[9] = AUCTION.win; }
  else row(bidder, room.used.length, "", "empty", gain[bidder]);
  for (const [id, yes] of Object.entries(guesses)) {
    gain[id] = yes === ok ? AUCTION.right : 0;
    row(id, 0, yes ? "Reușește" : "Nu reușește", yes === ok ? "valid" : "invalid", gain[id]);
  }
  for (const id in gain) game.players[id].score += gain[id];
  ended(room);
  settle(room, now, { kind: "gata", id: bidder, ok, bid, got: room.used.length, guesses, gain, out: [] }, RESULT_MS, bidder);
}

export const licitatie = knockout("licitatie", {
  // done: rundele încheiate; dry: categorii la rând fără ofertă; running: cine mai licitează; bids: ultima ofertă a fiecăruia; cap: cel mult cât
  fields: () => ({ done: 0, dry: 0, starter: null, stage: null, running: [], bids: {}, bid: 0, bidder: null, cap: 0, turn: null, limit: 0, guesses: {} }),
  begin: (room) => { Object.assign(room, { done: 0, dry: 0, starter: null }); },
  next(room, now) {
    enroll(room);
    room.round = room.done; // o licitație fără oferte sau întreruptă nu e o rundă jucată
    newRound(room, now);
  },
  deal(room) {
    room.starter = room.starter ? after(room, room.alive, room.starter) : random(room.alive);
    Object.assign(room, { running: [...room.alive], bids: {}, bid: 0, bidder: null, guesses: {}, turn: room.starter, cap: capOf(room, room.categories[0]) });
    stage(room, "oferte", room.startedAt, AUCTION.turn);
  },

  command(room, id, { t, n, yes }, now) {
    if (room.phase !== "playing" || now < room.startedAt) return;
    if (room.stage === "oferte" && room.turn === id) {
      if (t === "pass") { pass(room, id, now); return {}; }
      if (t !== "bid" || !Number.isInteger(n) || n <= room.bid || n > room.cap) return;
      Object.assign(room, { bid: n, bidder: id });
      room.bids[id] = n;
      step(room, now);
      return {};
    }
    if (t !== "guess" || typeof yes !== "boolean" || room.stage !== "preziceri" || !guessers(room).includes(id) || id in room.guesses) return;
    room.guesses[id] = yes;
    if (allGuessed(room)) trial(room, now);
    return {};
  },
  may: (room, id) => room.stage === "proba" && room.bidder === id,
  answer(room, id, c, now) {
    const old = taken(room, c);
    if (old) return { why: "used", by: old.by };
    record(room, id, c, Math.min(now - room.startedAt, room.limit), { points: 0 }); // punctele vin abia la final
    use(room, id, c);
    if (room.used.length >= room.bid) close(room, now, true);
  },
  expire(room, now) {
    if (room.stage === "oferte") return pass(room, room.turn, now);
    if (room.stage === "adjudecat" && guessers(room).length) return stage(room, "preziceri", now, AUCTION.guess);
    if (room.stage === "proba") return close(room, now, false);
    trial(room, now);
  },
  check: (room, now) => { if (room.stage === "preziceri" && allGuessed(room)) trial(room, now); },
  leave(room, id, now) {
    if (room.phase !== "playing") return;
    if (room.stage !== "oferte") {
      if (room.bidder !== id) return;
      settle(room, now, { kind: "plecat", id, out: [] }, LEFT_MS, id);
      return ended(room);
    }
    room.running = room.running.filter((x) => x !== id);
    if (room.bidder === id) { // oferta lui cade: rămâne cea mai mare dintre ale celor care mai licitează
      room.bidder = room.running.filter((x) => room.bids[x]).sort((a, b) => room.bids[b] - room.bids[a])[0] ?? null;
      room.bid = room.bids[room.bidder] ?? 0;
    }
    if (room.turn === id || room.running.length <= 1) step(room, Math.max(now, room.startedAt));
  },

  over: (room) => room.done >= room.settings.rounds,
  /** După puncte; cei la egalitate împart locul. */
  groups(room) {
    const by = Map.groupBy(room.alive, (id) => room.game.players[id].score);
    return [...by.keys()].sort((a, b) => b - a).map((score) => by.get(score));
  },
  cheers: (room, id) => room.phase === "playing" && room.stage === "proba" && room.bidder !== id,

  /** Se vede cine a prezis, nu și ce; prezicerile apar în event, la final. */
  view: (room) => ({ stage: room.stage, running: room.running, bids: room.bids, bid: room.bid, bidder: room.bidder, cap: room.cap, turn: room.turn, limit: room.limit, guessed: Object.keys(room.guesses) }),
  mine: (room, id) => ({ guess: room.guesses?.[id] ?? null }),
  seat: (room, id) => ({ score: room.game?.players[id]?.score ?? 0 }),
});
