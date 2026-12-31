// Party: ce se întâmplă între jocuri. Fiecare joc îl conduce motorul lui, neschimbat; aici se aleg jocurile, se dau punctele Party și se trece mai departe.
// room.party: { settings, run }; run e null în lobby. Fazele camerei în plus: „party” (primul vot sau anunțul jocului), iar cu run, „finished” = între jocuri sau finalul.
import { PARTY, capOf, configure, fits, planOf, pointsOf, rulesOf } from "../public/shared/party.js";
import { ENGINES } from "./games/index.js";
import { random } from "./games/ballot.js";
import { active, byId, online } from "./seats.js";

const READY_OFFLINE_MS = 30_000; // cât așteptăm un deconectat la „Gata”
const FEW = "Mai trebuie un jucător conectat.";

const running = (room) => room.party?.run;
/** Se așteaptă „Gata”: între jocuri sau la primul vot. */
const waiting = (room, run) => !run.over && !run.now && (room.phase === "finished" || (room.phase === "party" && !run.schedule[run.games.length]));

/** Pornește turneul cu toți cei din cameră. */
export function begin(room, now) {
  const { settings } = room.party, ids = active(room).map((p) => p.id);
  if (online(room).length < 2) return { error: "E nevoie de minimum 2 jucători conectați." };
  const { error, games, count } = planOf(settings, ids.length);
  if (error) return { error: `${error}.` };
  const bag = [...games];
  // schedule: jocurile, în ordine; null = încă nedecis. now: jocul în curs { ids, gone }. games: cele jucate { mode, points, gone }.
  const run = room.party.run = {
    ids, over: false, at: now, now: null, games: [], ready: [], options: [], picks: {}, choice: null,
    schedule: Array.from({ length: count }, (_, i) => (settings.pick === "manual" ? games[i] : settings.pick === "vote" ? null : bag.splice(bag.indexOf(random(bag)), 1)[0])),
  };
  room.seq++;
  room.phase = "party";
  prepare(room, run);
  if (!run.options.length) announce(room, run, now);
}

/** Jocul următor se potrivește cu câți au rămas; altfel îl înlocuiește unul nejucat, iar dacă nu mai e niciunul, turneul se scurtează. */
function prepare(room, run) {
  const k = run.games.length, n = active(room).length, { pick, games } = room.party.settings;
  run.options = [];
  run.picks = {};
  const unused = () => (pick === "manual" ? Object.keys(ENGINES) : games).filter((m) => !run.schedule.includes(m) && fits(m, n));
  if (n < 2) return; // se așteaptă să revină cineva
  while (k < run.schedule.length) {
    const mode = run.schedule[k];
    if (mode && fits(mode, n)) return;
    const open = unused();
    if (!mode && open.length > 1) {
      while (run.options.length < PARTY.options && open.length) run.options.push(open.splice(open.indexOf(random(open)), 1)[0]);
      return;
    }
    if (open.length) { run.schedule[k] = random(open); return; }
    run.schedule.splice(k, 1);
  }
  run.over = true;
}

/** De la clasament la jocul următor; votul se închide acum. */
function advance(room, run, now) {
  if (online(room).length < 2) return { error: FEW };
  const k = run.games.length;
  run.choice = null;
  if (run.options.length && run.options.every((m) => fits(m, active(room).length))) {
    const counts = run.options.map((m) => Object.values(run.picks).filter((x) => x === m).length), best = Math.max(...counts);
    run.schedule[k] = random(run.options.filter((_, i) => counts[i] === best));
    run.choice = { options: run.options, counts };
    run.options = [];
  } else if (!run.schedule[k] || !fits(run.schedule[k], active(room).length)) {
    prepare(room, run); // a plecat cineva între timp
    if (run.over || run.options.length) { room.seq++; run.ready = []; return; }
  }
  room.seq++;
  room.phase = "party";
  announce(room, run, now);
}
function announce(room, run, now) {
  run.ready = [];
  room.deadline = now + PARTY.intro;
}

/** S-a terminat anunțul: motorul jocului pornește cu regulile duratei alese. */
export function launch(room, now) {
  const run = running(room), n = active(room).length;
  room.deadline = null;
  if (online(room).length < 2) return; // resume() reia anunțul când revine cineva
  if (!fits(run.schedule[run.games.length], n)) {
    prepare(room, run);
    if (run.over) { room.phase = "finished"; return; }
    if (!run.options.length) announce(room, run, now);
    return;
  }
  const mode = run.schedule[run.games.length], { length } = room.party.settings, cap = capOf(mode, length);
  for (const p of room.players) p.score = 0;
  Object.assign(room, { mode, settings: rulesOf(mode, length), game: null, until: cap && now + cap * 60_000 }, ENGINES[mode].blank());
  run.now = { ids: active(room).map((p) => p.id), gone: [] };
  ENGINES[mode].start(room, now);
}

/** După orice schimbare din cameră: jocul tocmai încheiat primește punctele Party o singură dată, iar dacă sunt toți gata, se merge mai departe. */
export function settle(room, now) {
  const run = running(room);
  if (!run || run.over) return false;
  if (run.now && room.phase === "finished") {
    const { ids, gone } = run.now;
    run.games.push({ mode: room.mode, points: pointsOf(room.standings.filter((p) => ids.includes(p.id) && !gone.includes(p.id)), ids.length), gone });
    Object.assign(run, { now: null, at: now, ready: [], choice: null });
    for (const p of room.players) p.watching = !run.ids.includes(p.id); // cine a revenit joacă de la următorul
    room.seq++;
    prepare(room, run);
    if (run.games.length >= run.schedule.length) run.over = true;
    return true;
  }
  if (room.phase === "party" && !room.deadline && run.schedule[run.games.length] && online(room).length > 1) {
    announce(room, run, now);
    return true;
  }
  if (!waiting(room, run) || !run.ready.length) return false;
  const late = active(room).some((p) => !run.ready.includes(p.id) && (p.offlineSince == null || now - p.offlineSince < READY_OFFLINE_MS));
  return !late && !advance(room, run, now)?.error;
}

/** Cine iese în timpul unui joc l-a abandonat: zero puncte la el, chiar dacă revine. */
export function left(room, id) {
  const run = running(room);
  if (!run) return;
  run.ready = run.ready.filter((x) => x !== id);
  delete run.picks[id];
  if (run.now?.ids.includes(id) && room.phase !== "finished" && !run.now.gone.includes(id)) run.now.gone.push(id);
}
/** Participanții își păstrează locul și punctele și după ce ies. */
export const keeps = (room, p) => Boolean(running(room)?.ids.includes(p.id));
/** Doar privește: a venit după pornirea turneului sau a revenit într-un joc pe care nu l-a început ori l-a abandonat. */
export function watches(room, id) {
  const run = running(room);
  return Boolean(run) && !run.over && (!run.ids.includes(id) || Boolean(run.now && (!run.now.ids.includes(id) || run.now.gone.includes(id))));
}

/** Comenzile dintre jocuri. `rematch` rămâne la cameră. */
export function command(room, id, msg, now) {
  const { party } = room, { run } = party, host = room.host === id;
  if (msg.t === "ready" || msg.t === "pick") {
    if (!run || !byId(room, id) || !waiting(room, run)) return;
    if (msg.t === "ready") { if (!run.ready.includes(id)) run.ready.push(id); } else if (run.options.includes(msg.mode)) run.picks[id] = msg.mode;
    return;
  }
  if (!["start", "party", "end"].includes(msg.t)) return;
  if (!host) return { error: "Doar gazda poate face asta." };
  if (msg.t === "party") { if (!run) party.settings = configure(party.settings, msg.settings); return; }
  if (msg.t === "start") return run ? (waiting(room, run) ? advance(room, run, now) : undefined) : begin(room, now);
  if (run && !run.over && run.games.length) { // gazda încheie turneul mai devreme
    Object.assign(run, { over: true, schedule: run.schedule.slice(0, run.games.length), options: [] });
    Object.assign(room, { phase: "finished", deadline: null, seq: room.seq + 1 });
  }
}

/** Voturile rămân secrete până se alege jocul. */
export function view(room) {
  const { settings, run } = room.party;
  if (!run) return { settings, run: null };
  const { ids, over, at, games, ready, options, picks, choice, schedule } = run;
  return { settings, run: {
    over, at, games, ready, options, choice, schedule, picked: Object.keys(picks), starts: room.phase === "party" ? room.deadline : null,
    people: ids.map((id) => room.players.find((p) => p.id === id)).map(({ id, name, char, user, left: gone }) => ({ id, name, char, user, left: Boolean(gone) })),
  } };
}
export const mine = (room, id) => ({ picked: running(room)?.picks[id] ?? null });
