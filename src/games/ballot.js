// Votul secret al categoriei, folosit de Maraton și de jocurile de eliminare: trei propuneri, „Altele”, egalitatea hotărâtă de noroc.
import { online, byId } from "../seats.js";
import { WORDS, infoOf } from "../words.js";

export const random = (list) => list[crypto.getRandomValues(new Uint32Array(1))[0] % list.length];
/** O categorie la întâmplare; întâi domeniul, altfel cele cu multe categorii ar ieși mereu. */
export function anyOf(list) {
  const domain = random([...new Set(list.map((c) => c.domain))]);
  return random(list.filter((c) => c.domain === domain));
}

/** `times`: timpii și limitele, ca în CHOICE; `poolOf(room)`: din ce se poate alege; `begin(room, now)`: categoria e în room.categories, începe runda. */
export function ballot(times, poolOf, begin) {
  const unseen = (room) => poolOf(room).filter((c) => !room.shown.includes(c.id));
  /** Se mai pot cere altele: sunt destule nearătate în runda asta și votul nu s-a reluat deja de prea multe ori. */
  const canReroll = (room) => room.rerolls < times.rerolls && unseen(room).length >= times.options;

  /** Trei categorii, întâi dintre cele nejucate și din domenii diferite. */
  function propose(room, now) {
    const picked = [], pool = poolOf(room), fresh = unseen(room);
    for (const list of [fresh.filter((c) => !room.usedCategories.includes(c.id)), fresh, pool]) {
      while (picked.length < times.options) {
        const left = list.filter((c) => !picked.includes(c)), apart = left.filter((c) => !picked.some((p) => p.domain === c.domain)), from = apart.length ? apart : left;
        if (!from.length) break;
        picked.push(anyOf(from));
      }
    }
    Object.assign(room, { phase: "choosing", options: picked.map((c) => c.id), picks: {}, choice: null, categories: [], deadline: now + times.lead + times.ms });
    room.shown.push(...room.options);
  }

  /** Închide votul dacă au ales toți cei conectați, dacă majoritatea vrea altele sau dacă a trecut timpul. */
  function tally(room, now) {
    const voters = online(room).map((p) => p.id), voted = voters.filter((id) => id in room.picks);
    if (canReroll(room) && voted.filter((id) => room.picks[id] === "altele").length > voters.length / 2) {
      room.rerolls++;
      return propose(room, now);
    }
    if (now < room.deadline && (!voters.length || voted.length < voters.length)) return;
    const counts = room.options.map((_, i) => Object.values(room.picks).filter((v) => v === i).length), best = Math.max(...counts);
    const winner = random(room.options.filter((_, i) => counts[i] === best)); // la zero voturi, toate sunt la egalitate
    room.choice = { counts, winner, tie: counts.filter((n) => n === best).length > 1 };
    room.categories = [winner];
    room.usedCategories.push(winner);
    begin(room, now);
  }

  return {
    fields: () => ({ options: [], picks: {}, choice: null, shown: [], rerolls: 0 }),
    tally,
    open(room, now) {
      room.usedCategories ??= []; // rămâne și la revanșă: aceeași cameră nu repetă categoriile
      Object.assign(room, { shown: [], rerolls: 0 });
      propose(room, now);
    },
    /** Votul secret: `i` = a câta opțiune sau „altele”; `n` = a câta propunere, ca un vot întârziat să nu cadă pe alte categorii. */
    pick(room, id, { i, n }, now) {
      if (room.phase !== "choosing" || n !== room.rerolls || !byId(room, id)) return;
      if (!(i === "altele" ? canReroll(room) : Number.isInteger(i) && i >= 0 && i < room.options.length)) return;
      room.picks[id] = i;
      tally(room, now);
    },
    leave: (room, id) => { delete room.picks?.[id]; },
    /** Cât se votează, ceilalți află doar cine a ales, nu și ce. */
    view: (room) => ({
      cats: Object.fromEntries([...new Set([...(room.options ?? []), ...room.categories])].map((id) => infoOf(room[WORDS], id)).filter(Boolean).map(({ active: _, ...c }) => [c.id, c])),
      options: room.options, choice: room.choice, rerolls: room.rerolls, more: room.phase === "choosing" && canReroll(room), chosen: Object.keys(room.picks ?? {}),
    }),
    mine: (room, id) => ({ pick: room.picks?.[id] ?? null }),
  };
}
