// O cameră: locurile, gazda, jocul ales și lobby-ul. Funcții pure față de rețea: primesc camera și ora curentă.
// Ce se întâmplă între Start și podium e în motorul jocului ales (src/games/).
import { CHARACTERS, MAX_PLAYERS, cleanName, isChar } from "../public/shared/rules.js";
import { GAMES, allowed, defaults, playable } from "../public/shared/games.js";
import { ENGINES } from "./games/index.js";
import { nameKey } from "./names.js";
import * as party from "./party.js";
import { partyDefaults } from "../public/shared/party.js";
import { active, here, online, present, seatOf } from "./seats.js";

export { present, seatOf };
export { REVEAL_MS } from "./games/classic.js";
export { reportOf } from "./games/rounds.js";

const HOST_OFFLINE_MS = 30_000;
const SEAT_OFFLINE_MS = 120_000;
const EMPTY_MS = 30 * 60_000;
const IDLE_MS = 2 * 3600_000;

const engine = (room) => ENGINES[room.mode];

/** `mode`: jocul ales sau null, dacă gazda îl alege din lobby. `forParty`: camera joacă un turneu Party, deci nu are un singur joc. */
export function createRoom(code, now, mode = "classic", forParty = false) {
  return {
    code,
    phase: "lobby",
    seq: 0, // crește la fiecare rundă și nu se resetează niciodată: comenzile vechi nu mai corespund
    mode,
    settings: defaults(mode ?? "classic"),
    usedLetters: [],
    host: null,
    nextId: 1,
    players: [],
    proposals: [], // acceptate prin vot, încă netrimise în stocarea permanentă
    game: null, // fișa partidei în curs, vezi history.js
    saves: [], // partide încheiate, încă nepreluate pentru scrierea în D1
    party: forParty ? { settings: partyDefaults(), run: null } : null, // turneul, vezi party.js
    invites: {}, // cont → { by, at, no }: prietenii chemați din lobby
    ...ENGINES[mode ?? "classic"].blank(),
    activeAt: now,
    emptySince: now,
  };
}

/** `token` e locul din această cameră; `user` e ID-ul permanent al contului, dacă există, ajunge la ceilalți doar ca să-i poată deschide profilul, cu regulile lui. */
export function join(room, token, rawName, now, look, user = null) {
  const name = cleanName(rawName);
  if (!name) return { error: "Introdu un nume." };
  if (typeof token !== "string" || token.length < 16 || token.length > 64) return { error: "Sesiune invalidă." };

  // Același loc după reconectare. Contul își regăsește locul și de pe alt telefon, dacă acolo s-a deconectat sau intră cu același nume.
  let player = room.players.find((p) => p.token === token)
    ?? (user && present(room).find((p) => p.user === user && (p.offlineSince != null || nameKey(p.name) === nameKey(name))));
  if ((!player || player.left) && present(room).length >= MAX_PLAYERS) {
    return { error: `Camera e plină (${MAX_PLAYERS} jucători).` };
  }
  if (present(room).some((p) => p !== player && nameKey(p.name) === nameKey(name))) return { error: `În cameră e deja cineva cu numele „${name}”. Alege altul.`, name: true };
  // După o pauză în care nu a fost nimeni conectat, ceilalți primesc din nou tot timpul de revenire.
  if (!here(room).length) for (const p of present(room)) p.offlineSince = now;
  if (!player) {
    player = { id: `p${room.nextId++}`, token, score: 0 };
    room.players.push(player);
  }
  player.token = token;
  // La o reconectare fără cont (sesiunea nu a putut fi citită), locul rămâne al aceluiași cont.
  player.user = user ?? (player.left ? null : player.user) ?? null;
  player.name = name;
  player.char = pickCharacter(room, player, look?.char);
  player.left = false;
  player.offlineSince = null;
  player.watching = party.watches(room, player.id);
  if (!seatOf(room, room.host)) room.host = player.id;
  room.activeAt = now;
  room.emptySince = null;
  engine(room)?.back?.(room, now);
  party.settle(room, now);
  return { id: player.id };
}

export function setOffline(room, id, now) {
  const p = seatOf(room, id);
  if (!p || p.offlineSince != null) return false;
  p.offlineSince = now;
  if (!here(room).length) room.emptySince = now;
  engine(room)?.check(room, now);
  party.settle(room, now);
  return true;
}

export function leave(room, id, now) {
  const p = seatOf(room, id), game = engine(room);
  if (!p) return;
  party.left(room, id);
  p.left = true; // punctajul rămâne, dacă revine în aceeași partidă
  if (!party.keeps(room, p) && !game?.keeps(room, p)) room.players = room.players.filter((x) => x !== p);
  game?.leave(room, id, now);
  if (room.host === id) room.host = nextHost(room)?.id ?? null;
  if (!here(room).length) room.emptySince ??= now;
  if (active(room).length) {
    game?.check(room, now);
    return void party.settle(room, now);
  }
  conclude(room, now);
  toLobby(room);
}

/** Gazda rămâne printre cei care joacă, dacă mai e vreunul. */
const nextHost = (room) => online(room)[0] ?? here(room)[0] ?? active(room)[0] ?? present(room)[0];

/** Înapoi în lobby, cu același joc sau cu aceeași configurație Party; spectatorii joacă și ei de acum. */
function toLobby(room) {
  room.players = present(room);
  for (const p of room.players) { p.score = 0; p.watching = false; }
  Object.assign(room, { phase: "lobby", game: null }, engine(room)?.blank());
  if (room.party) { room.mode = null; room.party.run = null; }
}

/** Partida s-a jucat până la capăt, dar s-a plecat înainte de podium: e încheiată, nu abandonată. */
export const conclude = (room, now) => engine(room)?.conclude(room, now);

const NO_CATEGORY = "Nu mai e nicio categorie de jucat. Adaugă domenii din Regulile.";
function start(room, now) {
  if (!playable(room.mode) || !engine(room)) return { error: "Alegeți întâi jocul." };
  const { name, players: [min, max] } = GAMES[room.mode];
  if (online(room).length < min) return { error: `E nevoie de minimum ${min} jucători conectați.` };
  if (active(room).length > max) return { error: `${name} se joacă în cel mult ${max}.` };
  if (engine(room).pool?.(room) === 0) return { error: NO_CATEGORY };
  return engine(room).start(room, now);
}

/** Personajul rămâne al jucătorului și după ce iese, cât timp mai sunt altele libere; la prima intrare contează preferința. */
function pickCharacter(room, player, preferred) {
  const free = (list) => [...Array(CHARACTERS).keys()].filter((c) => !list.some((p) => p !== player && p.char === c));
  const now = free(present(room));
  const wanted = player.char ?? preferred;
  if (now.includes(wanted)) return wanted;
  return free(room.players)[0] ?? now[0];
}

/** Aplică tot ce a expirat până la `now`. Întoarce true dacă s-a schimbat ceva. */
export function tick(room, now) {
  let changed = false;
  if (room.deadline && now >= room.deadline) {
    changed = true;
    if (room.phase === "party") party.launch(room, now); else engine(room).expire(room, now);
  }
  if (here(room).length) {
    const gone = (p, ms) => p?.offlineSince != null && now - p.offlineSince >= ms;
    if (gone(seatOf(room, room.host), HOST_OFFLINE_MS)) {
      room.host = nextHost(room).id;
      changed = true;
    }
    for (const p of present(room).filter((x) => gone(x, SEAT_OFFLINE_MS))) {
      leave(room, p.id, now);
      changed = true;
    }
    changed = engine(room)?.check(room, now) || changed;
  }
  return party.settle(room, now) || changed;
}

export const isExpired = (room, now) =>
  now - room.activeAt >= IDLE_MS || (room.emptySince != null && now - room.emptySince >= EMPTY_MS);

/** Următorul moment la care camera trebuie trezită. */
export function nextWake(room) {
  const times = [room.activeAt + IDLE_MS];
  if (room.deadline) times.push(room.deadline);
  if (room.emptySince != null) times.push(room.emptySince + EMPTY_MS);
  else {
    for (const p of present(room)) {
      if (p.offlineSince == null) continue;
      times.push(p.offlineSince + SEAT_OFFLINE_MS);
      if (p.id === room.host) times.push(p.offlineSince + HOST_OFFLINE_MS);
    }
  }
  return Math.min(...times);
}

/** Comenzile unui jucător. Întoarce { error }, { quiet: true } (doar salvare) sau nimic. */
export function command(room, id, msg, now) {
  const res = obey(room, id, msg, now);
  return party.settle(room, now) ? { ...res, quiet: false } : res;
}
function obey(room, id, msg, now) {
  const player = seatOf(room, id);
  if (!player) return { quiet: true };
  const ticked = tick(room, now);
  room.activeAt = now;
  if (msg.t === "leave") return leave(room, id, now);
  if (msg.seq !== room.seq) return; // comandă de la o rundă anterioară: retrimitem doar starea

  if (msg.t === "look") {
    if (room.phase !== "lobby") return;
    const char = msg.look?.char;
    if (!isChar(char)) return;
    if (present(room).some((p) => p !== player && p.char === char)) return { error: "Personajul e deja luat. Alege altul." };
    player.char = char;
    return;
  }

  if (room.party) {
    if (player.watching && !(room.host === id && ["start", "next", "end", "rematch", "party"].includes(msg.t))) return { quiet: !ticked };
    const { run } = room.party;
    if (msg.t === "rematch" && room.host === id) {
      if (!run?.over && !(run && room.phase === "party" && !run.games.length)) return;
      toLobby(room);
      room.seq++;
      return msg.again ? party.begin(room, now) : undefined;
    }
    if (["lobby", "party", "finished"].includes(room.phase) && msg.t !== "propose") return party.command(room, id, msg, now);
  }
  if (!["mode", "settings", "rematch"].includes(msg.t) && !(msg.t === "start" && room.phase === "lobby")) return engine(room)?.command(room, id, msg, now, ticked);

  if (room.host !== id) return { error: "Doar gazda poate face asta." };
  if (msg.t === "rematch") {
    if (room.phase === "finished") toLobby(room);
  } else if (msg.t === "mode") {
    if (!["lobby", "finished"].includes(room.phase)) return { error: "Jocul se schimbă doar din lobby sau după podium." };
    if (!playable(msg.mode)) return { error: "Jocul ăsta vine în curând." };
    if (room.phase === "finished") toLobby(room);
    if (msg.mode === room.mode) return;
    room.mode = msg.mode;
    Object.assign(room, { settings: defaults(msg.mode) }, engine(room).blank());
  } else if (room.phase !== "lobby") return;
  else if (msg.t === "start") return start(room, now);
  else {
    for (const [key, setting] of Object.entries(GAMES[room.mode]?.settings ?? {})) {
      if (allowed(setting, msg.settings?.[key])) room.settings[key] = msg.settings[key];
    }
  }
}

/** Ce văd toți jucătorii; motorul adaugă partea lui. Nu conține tokenuri. */
export function publicState(room, now) {
  const game = room.phase === "party" ? null : engine(room); // între două jocuri nu e niciunul
  return {
    t: "state",
    now,
    code: room.code,
    phase: room.phase,
    seq: room.seq,
    mode: game ? room.mode : null,
    party: room.party ? party.view(room) : undefined,
    settings: room.settings,
    host: room.host,
    pool: room.phase === "lobby" ? game?.pool?.(room) : undefined, // cu zero, telefonul gazdei spune de ce nu se poate porni
    players: present(room).map((p) => ({
      id: p.id,
      user: p.user,
      name: p.name,
      char: p.char,
      score: p.score,
      online: p.offlineSince == null,
      watching: p.watching || undefined,
      ...game?.seat(room, p),
    })),
    ...game?.view(room),
  };
}
/** Reacțiile se văd în lobby; în timpul partidei, doar ale celor care o privesc. */
export const mayReact = (room, id) => Boolean(seatOf(room, id)) && (room.phase === "lobby" || Boolean(engine(room)?.cheers?.(room, id)));
export const privateState = (room, id) => ({ ...engine(room)?.mine(room, id), ...(room.party && party.mine(room, id)) });
