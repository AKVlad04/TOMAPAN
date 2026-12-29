// Ultimul rămas: scaune muzicale cu răspunsuri. Cine rămâne singur în picioare iese; dacă rămân mai mulți, se departajează între ei pe scaunele libere.
import { CHAIRS_MS, FINAL_WINS } from "../../public/shared/knockout.js";
import { drop, eligible, fresh, knockout, newRound, record, settle, taken, use } from "./knockout.js";

const LATE_MS = 350, HEAT_MS = 3000; // o departajare începe fără vot: cât se citește categoria nouă
const OUT_MS = 5200, TIE_MS = 3200, POINT_MS = 3800, WON_MS = 5000, LEFT_MS = 2400;

const isFinal = (room) => room.alive.length === 2;
/** Repetarea unei runde nehotărâte: categorie nouă, aleasă de server. */
const again = (room, now) => { newRound(room, now, fresh(room, eligible(room)), HEAT_MS); };

function next(room, now) {
  if (room.heat && room.standing.length > 1) return again(room, now);
  Object.assign(room, { heat: false, standing: [...room.alive], seated: [] });
  if (isFinal(room)) room.wins = Object.fromEntries(room.alive.map((id) => [id, room.wins[id] ?? 0]));
  newRound(room, now);
}

/** Toate scaunele sunt ocupate sau a expirat timpul. */
function close(room, now) {
  if (isFinal(room)) {
    const id = room.seated[0]?.id;
    if (!id) { room.heat = true; return settle(room, now, { kind: "again", final: true, ids: room.standing, out: [] }, TIE_MS); }
    room.heat = false;
    if (++room.wins[id] < FINAL_WINS) return settle(room, now, { kind: "point", id, final: true, out: [] }, POINT_MS);
    const out = room.alive.filter((x) => x !== id);
    drop(room, out);
    return settle(room, now, { kind: "won", id, final: true, out }, WON_MS, out[0]);
  }
  room.heat = room.standing.length > 1;
  if (room.heat) return settle(room, now, { kind: "tie", ids: room.standing, out: [] }, TIE_MS);
  const out = [...room.standing];
  drop(room, out);
  settle(room, now, { kind: "out", id: out[0], out }, OUT_MS, out[0]);
}

export const ultimul = knockout("ultimul", {
  // heat: runda continuă printr-o departajare; standing: cine mai caută scaun; seated: cine are deja, cu răspunsul lui
  fields: () => ({ standing: [], seated: [], wins: {}, heat: false }),
  begin: (room) => { Object.assign(room, { wins: {}, heat: false }); },
  next,
  deal(room) { room.deadline = room.startedAt + CHAIRS_MS + LATE_MS; },

  may: (room, id) => room.standing.includes(id),
  answer(room, id, c, now) {
    const old = taken(room, c);
    if (old) return { why: "used", by: old.by };
    const ms = Math.min(now - room.startedAt, CHAIRS_MS);
    record(room, id, c, ms, { fast: Number(!room.used.length) });
    use(room, id, c);
    room.standing = room.standing.filter((x) => x !== id);
    room.seated.push({ id, name: c.name });
    if (room.standing.length === 1) close(room, now);
  },
  expire: close,
  /** Cine pleacă e cel ieșit în runda asta: ceilalți trec împreună mai departe. */
  leave(room, id, now) {
    room.standing = room.standing.filter((x) => x !== id);
    room.seated = room.seated.filter((s) => s.id !== id);
    room.heat = false;
    if (room.phase === "playing") settle(room, now, { kind: "left", id, out: [id] }, LEFT_MS, id);
  },

  view: ({ standing, seated, heat, alive, event, phase }) => ({ standing, seated, heat, limit: CHAIRS_MS, final: alive.length === 2 && phase !== "outcome" || Boolean(event?.final) }),
  seat: (room, id) => ({ wins: room.wins[id] ?? 0 }),
});
