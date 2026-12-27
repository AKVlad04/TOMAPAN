// Prietenii, blocările și profilul public, peste D1. Prezența e în hub.js.
import { readStats } from "./stats.js";

/** Relația văzută de `me`: friend, sent, incoming, blocked sau null. `hidden`: celălalt l-a blocat; nu se spune nimănui. */
async function relationOf(db, me, other) {
  const { results } = await db.prepare("SELECT user_id, kind FROM links WHERE (user_id = ?1 AND other_id = ?2) OR (user_id = ?2 AND other_id = ?1)").bind(me, other).all();
  const mine = results.find((r) => r.user_id === me)?.kind, theirs = results.find((r) => r.user_id === other)?.kind;
  return { relation: name(mine, theirs), hidden: theirs === "block" };
}
const name = (mine, theirs) => (mine === "block" ? "blocked" : mine === "friend" ? "friend" : theirs === "request" ? "incoming" : mine === "request" ? "sent" : null);

/** Ce se poate face din fiecare relație. */
const FROM = {
  add: [null, "incoming"], accept: ["incoming"], refuse: ["incoming"], cancel: ["sent"], remove: ["friend"],
  block: [null, "incoming", "sent", "friend"], unblock: ["blocked"],
};

/** Întoarce relația de după, chiar dacă între timp s-a schimbat și acțiunea nu mai avea sens. */
export async function relate(db, me, other, act, now) {
  if (!FROM[act] || me === other) return null;
  const { relation } = await relationOf(db, me, other);
  if (FROM[act].includes(relation)) {
    const run = (sql) => db.prepare(sql).bind(me, other, now), drop = (kind) => `DELETE FROM links WHERE kind = '${kind}' AND ?3 > 0 AND user_id = `;
    if (relation === "incoming" && (act === "add" || act === "accept")) await db.batch([
      run("UPDATE links SET kind = 'friend', at = ?3 WHERE user_id = ?2 AND other_id = ?1 AND kind = 'request'"),
      run(`INSERT INTO links SELECT ?1, ?2, 'friend', ?3 WHERE EXISTS (SELECT 1 FROM links WHERE user_id = ?2 AND other_id = ?1 AND kind = 'friend')
        ON CONFLICT DO UPDATE SET kind = 'friend', at = ?3 WHERE kind <> 'block'`),
    ]);
    // O cerere către cineva care te-a blocat rămâne „trimisă”: refuzul ar da blocarea de gol. El nu o vede.
    else if (act === "add") await run("INSERT OR IGNORE INTO links SELECT ?1, id, 'request', ?3 FROM users WHERE id = ?2").all();
    else if (act === "refuse") await run(`${drop("request")} ?2 AND other_id = ?1`).all();
    else if (act === "cancel") await run(`${drop("request")} ?1 AND other_id = ?2`).all();
    else if (act === "unblock") await run(`${drop("block")} ?1 AND other_id = ?2`).all();
    else if (act === "remove") await db.batch([run(`${drop("friend")} ?1 AND other_id = ?2`), run(`${drop("friend")} ?2 AND other_id = ?1`)]);
    else await db.batch([
      run("INSERT INTO links SELECT ?1, id, 'block', ?3 FROM users WHERE id = ?2 ON CONFLICT DO UPDATE SET kind = 'block', at = ?3"),
      run("DELETE FROM links WHERE user_id = ?2 AND other_id = ?1 AND kind <> 'block' AND ?3 > 0"),
    ]);
  }
  return relationOf(db, me, other);
}

export async function friendIds(db, me) {
  const { results } = await db.prepare("SELECT other_id FROM links WHERE user_id = ? AND kind = 'friend'").bind(me).all();
  return results.map((r) => r.other_id);
}

/** Prietenii, cererile și blocările. Username-ul unui cont ascuns nu apare la cererea trimisă. */
export async function readFriends(db, me) {
  const { results } = await db.prepare(`SELECT l.kind, u.id, u.name, u.char, l.at,
      CASE WHEN l.kind = 'friend' OR u.profile_visible OR u.searchable THEN u.username END AS username
    FROM links l JOIN users u ON u.id = l.other_id WHERE l.user_id = ?1
    UNION ALL SELECT 'incoming', u.id, u.name, u.char, l.at, u.username
    FROM links l JOIN users u ON u.id = l.user_id WHERE l.other_id = ?1 AND l.kind = 'request'
      AND NOT EXISTS (SELECT 1 FROM links m WHERE m.user_id = ?1 AND m.other_id = l.user_id AND m.kind <> 'request')
    ORDER BY 5 DESC`).bind(me).all();
  const of = (kind) => results.filter((r) => r.kind === kind).map(({ kind: _, ...person }) => person);
  const incoming = of("incoming");
  return {
    friends: of("friend").sort((a, b) => a.name.localeCompare(b.name, "ro")), incoming,
    sent: of("request").filter((p) => !incoming.some((x) => x.id === p.id)), blocked: of("block"),
  };
}

const LINKED = `LEFT JOIN links m ON m.user_id = ?1 AND m.other_id = o.id LEFT JOIN links t ON t.user_id = o.id AND t.other_id = ?1`;
const OPEN = "COALESCE(m.kind, '') <> 'block' AND COALESCE(t.kind, '') <> 'block'"; // fără blocări, în niciun sens
const people = (rows) => rows.map(({ mine, theirs, ...person }) => ({ ...person, relation: name(mine, theirs) }));

/** Începutul username-ului, doar printre cei care acceptă să fie găsiți. „~” vine după orice caracter permis în username. */
export async function searchUsers(db, me, text) {
  const { results } = await db.prepare(`SELECT o.id, o.username, o.name, o.char, m.kind AS mine, t.kind AS theirs FROM users o ${LINKED}
    WHERE o.username >= ?2 AND o.username < ?2 || '~' AND o.searchable = 1 AND o.id <> ?1 AND ${OPEN} ORDER BY o.username LIMIT 10`).bind(me, text).all();
  return people(results);
}

/** Cu cine a jucat, o singură dată fiecare, cu numele și personajul din ultima partidă comună. */
export async function readRecent(db, me) {
  const { results } = await db.prepare(`SELECT o.*, m.kind AS mine, t.kind AS theirs FROM (
      SELECT p.user_id AS id, p.name, p.char, MAX(g.ended_at) AS at, COUNT(*) AS games
      FROM game_players i JOIN game_players p ON p.game_id = i.game_id AND p.user_id <> ?1 JOIN games g ON g.id = i.game_id
      WHERE i.user_id = ?1 GROUP BY p.user_id) o ${LINKED} WHERE ${OPEN} ORDER BY o.at DESC LIMIT 20`).bind(me).all();
  return people(results);
}

/** Profilul văzut de altcineva. Ascuns, blocat sau inexistent dau același răspuns; prietenii îl văd și când e ascuns. */
export async function readPerson(db, me, id) {
  const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  const { relation, hidden } = await relationOf(db, me, id);
  if (!user || hidden || !(user.profile_visible || relation === "friend" || id === me)) return { id, closed: true, relation };
  const { games, wins, winRate, average, record, bestRound, bestLetter } = await readStats(db, id);
  return {
    id, relation, username: user.username, name: user.name, char: user.char, createdAt: user.created_at,
    stats: { games: games.length, wins, winRate, average, record: record?.score ?? null, bestRound: bestRound?.score ?? null, bestLetter },
  };
}
