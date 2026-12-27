// Starea unei camere și toate tranzițiile ei. Funcții pure față de rețea: primesc camera și ora curentă.
// Faze: lobby → starting → playing → (grace) → collecting → results → ... → finished → lobby
import {
  CATEGORIES, LETTERS, SETTINGS, MIN_PLAYERS, MAX_PLAYERS, MAX_NAME, MAX_ANSWER, countFilled, stopRule,
} from "../public/shared/rules.js";
import { pickLetter, scoreRound } from "./scoring.js";

const STARTING_MS = 2500;
const COLLECT_MS = 2000; // cât așteptăm răspunsurile finale de la telefoane
const HOST_OFFLINE_MS = 30_000;
const SEAT_OFFLINE_MS = 120_000;
const EMPTY_MS = 30 * 60_000;
const IDLE_MS = 2 * 3600_000;

const IN_ROUND = ["starting", "playing", "grace", "collecting"];

export function createRoom(code, now) {
  return {
    code,
    phase: "lobby",
    seq: 0, // crește la fiecare rundă și nu se resetează niciodată: comenzile vechi nu mai corespund
    round: 0,
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, s.default])),
    categories: CATEGORIES.map((c) => c.id),
    usedLetters: [],
    letter: null,
    startedAt: null,
    deadline: null,
    stoppedBy: null,
    host: null,
    nextId: 1,
    players: [],
    accepted: {}, // categorie → id-uri necunoscute dicționarului, valabile până la finalul partidei (completat de vot, M3)
    answers: {}, // participanții rundei curente → răspunsuri; privat până la results
    locked: [],
    final: [],
    results: null,
    standings: null,
    activeAt: now,
    emptySince: now,
  };
}

const active = (room) => room.players.filter((p) => !p.left);
const online = (room) => active(room).filter((p) => p.offlineSince == null);
const byId = (room, id) => active(room).find((p) => p.id === id);

export function join(room, token, rawName, now) {
  const name = String(rawName || "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  if (!name) return { error: "Introdu un nume." };
  if (typeof token !== "string" || token.length < 16 || token.length > 64) return { error: "Sesiune invalidă." };

  let player = room.players.find((p) => p.token === token);
  if ((!player || player.left) && active(room).length >= MAX_PLAYERS) {
    return { error: `Camera e plină (${MAX_PLAYERS} jucători).` };
  }
  // După o pauză în care nu a fost nimeni conectat, ceilalți primesc din nou tot timpul de revenire.
  if (!online(room).length) for (const p of active(room)) p.offlineSince = now;
  if (!player) {
    player = { id: `p${room.nextId++}`, token, score: 0 };
    room.players.push(player);
  }
  const taken = active(room).filter((p) => p !== player).map((p) => p.name);
  player.name = name;
  for (let i = 2; taken.includes(player.name); i++) player.name = `${name} ${i}`;
  player.left = false;
  player.offlineSince = null;
  if (!byId(room, room.host)) room.host = player.id;
  room.activeAt = now;
  room.emptySince = null;
  return { id: player.id };
}

export function setOffline(room, id, now) {
  const p = byId(room, id);
  if (!p || p.offlineSince != null) return false;
  p.offlineSince = now;
  if (!online(room).length) room.emptySince = now;
  scoreIfComplete(room);
  return true;
}

export function leave(room, id, now) {
  const p = byId(room, id);
  if (!p) return;
  p.left = true; // punctajul rămâne, dacă revine în aceeași partidă
  if (!p.score) room.players = room.players.filter((x) => x !== p);
  delete room.answers[id];
  if (room.host === id) room.host = (online(room)[0] || active(room)[0])?.id ?? null;
  if (!online(room).length) room.emptySince ??= now;
  if (!active(room).length) toLobby(room);
  else scoreIfComplete(room);
}

function toLobby(room) {
  room.players = active(room);
  for (const p of room.players) p.score = 0;
  Object.assign(room, {
    phase: "lobby", round: 0, letter: null, startedAt: null, deadline: null, stoppedBy: null,
    accepted: {}, answers: {}, locked: [], final: [], results: null, standings: null,
  });
}

function startRound(room, now) {
  if (online(room).length < MIN_PLAYERS) return { error: `E nevoie de minimum ${MIN_PLAYERS} jucători conectați.` };
  Object.assign(room, {
    phase: "starting",
    seq: room.seq + 1,
    round: room.round + 1,
    letter: pickLetter(LETTERS[room.settings.difficulty], room.usedLetters),
    startedAt: null,
    deadline: now + STARTING_MS,
    stoppedBy: null,
    answers: Object.fromEntries(active(room).map((p) => [p.id, {}])),
    locked: [], final: [], results: null, standings: null,
  });
}

function saveAnswers(room, id, raw) {
  if (!room.answers[id] || room.locked.includes(id) || !raw || typeof raw !== "object") return;
  room.answers[id] = Object.fromEntries(
    room.categories.map((cat) => [cat, String(raw[cat] ?? "").slice(0, MAX_ANSWER)])
  );
}

function collect(room, now) {
  room.phase = "collecting";
  room.deadline = now + COLLECT_MS;
  scoreIfComplete(room);
}

/** Calculează imediat ce au răspuns toți cei conectați; altfel decide expirarea din tick(). */
function scoreIfComplete(room) {
  if (!IN_ROUND.includes(room.phase)) return;
  const ids = Object.keys(room.answers);
  const waiting = online(room).some((p) => ids.includes(p.id) && !room.final.includes(p.id));
  if (!ids.length || (room.phase === "collecting" && !waiting)) finishRound(room);
}

function finishRound(room) {
  const { cells, totals } = scoreRound(room);
  const inRound = active(room).filter((p) => p.id in totals);
  for (const p of inRound) p.score += totals[p.id];
  room.results = {
    letter: room.letter,
    stoppedBy: byId(room, room.stoppedBy)?.name ?? null,
    players: inRound.map(({ id, name }) => ({ id, name, total: totals[id] })),
    cells,
  };
  const sorted = active(room).sort((a, b) => b.score - a.score);
  room.standings = sorted.map(({ id, name, score }) => ({
    id, name, score, rank: 1 + sorted.filter((x) => x.score > score).length,
  }));
  room.phase = room.settings.rounds && room.round >= room.settings.rounds ? "finished" : "results";
  room.deadline = null;
  room.answers = {};
}

/** Aplică tot ce a expirat până la `now`. Întoarce true dacă s-a schimbat ceva. */
export function tick(room, now) {
  let changed = false;
  if (room.deadline && now >= room.deadline) {
    changed = true;
    if (room.phase === "starting") {
      room.phase = "playing";
      room.startedAt = now;
      room.deadline = room.settings.seconds ? now + room.settings.seconds * 1000 : null;
    } else if (room.phase === "collecting") finishRound(room);
    else collect(room, now);
  }
  if (online(room).length) {
    const gone = (p, ms) => p?.offlineSince != null && now - p.offlineSince >= ms;
    if (gone(byId(room, room.host), HOST_OFFLINE_MS)) {
      room.host = online(room)[0].id;
      changed = true;
    }
    for (const p of active(room).filter((x) => gone(x, SEAT_OFFLINE_MS))) {
      leave(room, p.id, now);
      changed = true;
    }
  }
  return changed;
}

export const isExpired = (room, now) =>
  now - room.activeAt >= IDLE_MS || (room.emptySince != null && now - room.emptySince >= EMPTY_MS);

/** Următorul moment la care camera trebuie trezită. */
export function nextWake(room) {
  const times = [room.activeAt + IDLE_MS];
  if (room.deadline) times.push(room.deadline);
  if (room.emptySince != null) times.push(room.emptySince + EMPTY_MS);
  else {
    for (const p of active(room)) {
      if (p.offlineSince == null) continue;
      times.push(p.offlineSince + SEAT_OFFLINE_MS);
      if (p.id === room.host) times.push(p.offlineSince + HOST_OFFLINE_MS);
    }
  }
  return Math.min(...times);
}

/** Comenzile unui jucător. Întoarce { error }, { quiet: true } (doar salvare) sau nimic. */
export function command(room, id, msg, now) {
  const player = byId(room, id);
  if (!player) return { quiet: true };
  const ticked = tick(room, now);
  room.activeAt = now;
  if (msg.t === "leave") return leave(room, id, now);
  if (msg.seq !== room.seq) return; // comandă de la o rundă anterioară: retrimitem doar starea

  if (msg.t === "answers") {
    const before = countFilled(room.answers[id]);
    if (["playing", "grace", "collecting"].includes(room.phase)) saveAnswers(room, id, msg.answers);
    if (room.phase === "collecting" && msg.final && room.answers[id] && !room.final.includes(id)) {
      room.final.push(id);
      scoreIfComplete(room);
      return;
    }
    return { quiet: !ticked && countFilled(room.answers[id]) === before };
  }

  if (msg.t === "stop") {
    if (!["playing", "grace", "collecting"].includes(room.phase) || !room.answers[id]) return;
    saveAnswers(room, id, msg.answers);
    if (room.phase !== "playing") return; // altcineva a fost mai rapid
    const { need } = stopRule(now - room.startedAt, room.settings.seconds, room.categories.length);
    if (countFilled(room.answers[id]) < need) return { error: `Pentru STOP ai nevoie de ${need} răspunsuri.` };
    room.locked.push(id);
    room.final.push(id);
    room.stoppedBy = id;
    if (!room.settings.grace) return collect(room, now);
    room.phase = "grace";
    room.deadline = Math.min(now + room.settings.grace * 1000, room.deadline ?? Infinity);
    return;
  }

  if (room.host !== id) return { error: "Doar gazda poate face asta." };
  if (msg.t === "settings" && room.phase === "lobby") {
    for (const [key, { options }] of Object.entries(SETTINGS)) {
      if (options.includes(msg.settings?.[key])) room.settings[key] = msg.settings[key];
    }
  } else if (msg.t === "start" && (room.phase === "lobby" || room.phase === "results")) {
    return startRound(room, now);
  } else if (msg.t === "end" && room.phase === "results") {
    room.phase = "finished";
  } else if (msg.t === "rematch" && room.phase === "finished") {
    toLobby(room);
  }
}

/** Ce văd toți jucătorii. Nu conține răspunsuri, tokenuri sau litera înainte de start. */
export function publicState(room, now) {
  return {
    t: "state",
    now,
    code: room.code,
    phase: room.phase,
    seq: room.seq,
    round: room.round,
    settings: room.settings,
    categories: room.categories,
    letter: room.phase === "starting" ? null : room.letter,
    startedAt: room.startedAt,
    deadline: room.phase === "starting" ? null : room.deadline,
    stoppedBy: room.stoppedBy,
    host: room.host,
    players: active(room).map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      online: p.offlineSince == null,
      inRound: p.id in room.answers,
      filled: countFilled(room.answers[p.id]),
      locked: room.locked.includes(p.id),
    })),
    results: room.results,
    standings: room.standings,
  };
}
