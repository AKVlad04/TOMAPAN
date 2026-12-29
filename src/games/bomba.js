// Bomba: cine o ține răspunde și scapă de ea. Cât arde fitilul știe doar serverul; telefoanele primesc trei indicii, la momente alese și ele la întâmplare.
import { BOMB } from "../../public/shared/knockout.js";
import { byId } from "../seats.js";
import { drop, knockout, newRound, record, settle, taken, use } from "./knockout.js";

const FUSE = [20_000, 45_000];
const MARKS = [[0.2, 0.45], [0.55, 0.85]]; // între ce părți din fitil cade fiecare indiciu
const BOOM_MS = 4600, SAFE_MS = 2800;

const between = ([a, b]) => a + (b - a) * (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);

/** Cine prinde bomba: la întâmplare, dar nimeni nu ajunge să o fi ținut cu mai mult de două ori peste altul. Cei deconectați, doar dacă nu mai e altcineva. */
export function catcher(room, from) {
  const others = room.alive.filter((id) => id !== from), here = others.filter((id) => byId(room, id)?.offlineSince == null), list = here.length ? here : others;
  const least = Math.min(...list.map((id) => room.held[id] ?? 0));
  const chances = list.flatMap((id) => { const more = (room.held[id] ?? 0) - least; return more > 1 ? [] : Array(more ? 1 : 3).fill(id); });
  return chances[Math.floor(between([0, chances.length]))];
}
function give(room, id, since) {
  room.holder = id;
  room.since = since;
  room.held[id] = (room.held[id] ?? 0) + 1;
}
const pass = (room, now) => { room.passes++; give(room, catcher(room, room.holder), now + BOMB.flight); };

/** Următorul moment secret: un indiciu sau capătul fitilului. */
const arm = (room) => { room.deadline = room.last ? room.since + BOMB.grace : room.marks[room.heat] ?? room.fuse; };

export const bomba = knockout("bomba", {
  fields: () => ({ lives: {}, held: {}, holder: null, since: null, passes: 0, fuse: null, marks: [], heat: 0, last: false }),
  begin(room) {
    room.lives = Object.fromEntries(room.alive.map((id) => [id, room.settings.lives]));
    room.held = {};
  },
  next: (room, now) => { room.holder = null; newRound(room, now); },
  deal(room) {
    const burn = between(FUSE);
    Object.assign(room, { fuse: room.startedAt + burn, marks: MARKS.map((m) => room.startedAt + burn * between(m)), heat: 0, last: false, passes: 0 });
    give(room, catcher(room, null), room.startedAt);
    arm(room);
  },

  may: (room, id) => room.holder === id,
  answer(room, id, c, now) {
    const old = taken(room, c);
    if (old) return { why: "used", by: old.by };
    use(room, id, c);
    record(room, id, c, now - room.since);
    if (room.last) return settle(room, now, { kind: "safe", id }, SAFE_MS);
    pass(room, now);
    arm(room);
  },

  expire(room, now) {
    if (now < room.fuse) { while (now >= room.marks[room.heat]) room.heat++; return arm(room); }
    // Fitilul s-a terminat: cine abia a prins bomba mai are doar cât îi lipsește până la două secunde.
    if (now < room.since + BOMB.grace) { room.last = true; return arm(room); }
    const id = room.holder, left = --room.lives[id];
    if (!left) drop(room, [id]);
    settle(room, now, { kind: "boom", id, left, out: left ? [] : [id] }, BOOM_MS, id);
  },
  /** Cine pleacă cu bomba în mână o lasă altcuiva. */
  leave(room, id, now) { if (room.phase === "playing" && room.holder === id) { pass(room, now); arm(room); } },

  view: ({ phase, holder, since, passes, heat, last }) => ({ holder: phase === "choosing" ? null : holder, since, passes, heat, last }),
  seat: (room, id) => ({ lives: room.lives[id] ?? 0 }),
});
