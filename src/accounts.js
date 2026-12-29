// Conturile opționale: creare, autentificare, sesiuni și profil, peste D1. Jocul merge și fără ele.
import { PASSWORD, USERNAME, cleanName, isChar } from "../public/shared/rules.js";
import { Refusal, adminActions } from "./admin.js";
import { isOfficial, nameKey, nameRefusal } from "./names.js";
import { NOBODY } from "./password.js";
import { readFriends, readPerson, readRecent, relate, searchUsers } from "./social.js";
import { readGame, readGames, readStats } from "./stats.js";

const SESSION_MS = 60 * 24 * 3600_000;
const MINUTE = 60_000;
const MAX_BODY = 2048, MAX_ADMIN_BODY = 16_384; // panoul trimite liste de propuneri și de aliasuri
const SUSPENDED = "Contul e suspendat. Poți juca în continuare ca invitat.";

// ---------- sesiuni ----------

// „__Host-” cere https; pe http:// în rețeaua locală cookie-ul rămâne simplu.
const cookieName = (url) => (url.protocol === "https:" ? "__Host-tomapan" : "tomapan");
const cookie = (url, token, ms) =>
  `${cookieName(url)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${ms / 1000}${url.protocol === "https:" ? "; Secure" : ""}`;

function readToken(request, url) {
  const name = `${cookieName(url)}=`;
  const token = (request.headers.get("Cookie") ?? "").split("; ").find((c) => c.startsWith(name))?.slice(name.length);
  return /^[0-9a-f]{64}$/.test(token ?? "") ? token : null;
}

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const digest = async (token) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));

async function newSession(env, userId, until = Infinity) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32))), now = Date.now();
  const insert = env.DB.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(await digest(token), userId, now, Math.min(until, now + SESSION_MS));
  return { token, insert };
}

/** Utilizatorul din cookie, cu sesiunea lui, sau null. */
async function readSession(request, env, url) {
  const token = readToken(request, url);
  if (!token) return null;
  const row = await env.DB.prepare(`SELECT u.*, s.id AS session, s.expires_at FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ? AND u.suspended_at IS NULL`).bind(await digest(token), Date.now()).first();
  return row && { ...row, token };
}

/** Contul din spatele unei conexiuni WebSocket. O problemă la conturi nu oprește jocul: intră ca invitat. */
export async function accountOf(request, env, url) {
  if (request.headers.get("Origin") !== url.origin) return null;
  try {
    return await readSession(request, env, url);
  } catch (e) {
    console.error("Sesiunea nu a putut fi citită:", e);
    return null;
  }
}

// ---------- limitarea încercărilor ----------

/** Un IPv6 de acasă are un /64 întreg la dispoziție: îl numărăm ca pe o singură adresă. */
export function addressOf(request) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::"), left = head.split(":"), right = tail ? tail.split(":") : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return full.slice(0, 4).join(":");
}

async function limit(env, key, max, ms) {
  const wait = await env.GUARD.getByName(key).take(max, ms);
  if (!wait) return;
  const minutes = Math.ceil(wait / MINUTE);
  throw new Refusal(429, `Prea multe încercări. Mai încearcă peste ${minutes === 1 ? "un minut" : `${minutes} ${minutes < 20 ? "" : "de "}minute`}.`);
}

// ---------- cererile ----------

/** Administrator e doar contul cu ID-ul permanent din configurarea publicării (ADMIN_ID), oricum s-ar numi. */
export const isAdmin = (env, id) => Boolean(id) && id === env.ADMIN_ID;

/** `admin` doar arată intrarea în panou; dreptul se verifică la fiecare cerere, mai jos. `temporary`: intrat cu o parolă dată de administrator. */
const profileOf = (u, env) => ({
  id: u.id, username: u.username, name: u.name, char: u.char, createdAt: u.created_at,
  admin: isAdmin(env, u.id) || undefined, temporary: Boolean(u.temp_until) || undefined,
  privacy: { visible: Boolean(u.profile_visible), searchable: Boolean(u.searchable), invisible: Boolean(u.invisible) },
});

function checkPassword(password, username) {
  if (typeof password !== "string" || password.length < PASSWORD.min) throw new Refusal(400, `Parola are cel puțin ${PASSWORD.min} caractere.`);
  if (password.length > PASSWORD.max) throw new Refusal(400, "Parola e prea lungă.");
  if (password.toLowerCase() === username.toLowerCase()) throw new Refusal(400, "Parola nu poate fi la fel ca username-ul.");
}

const actions = {
  async "GET /api/account"({ session, env, url }) {
    if (!session) return { user: null };
    // O sesiune deschisă cu parola temporară nu se prelungește: expiră odată cu ea.
    if (session.temp_until || session.expires_at - Date.now() > SESSION_MS / 2) return { user: profileOf(session, env) };
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE id = ?").bind(Date.now() + SESSION_MS, session.session).run();
    return { user: profileOf(session, env), cookie: cookie(url, session.token, SESSION_MS) };
  },

  async "POST /api/account/signup"({ body, env, url, address }) {
    const username = String(body.username ?? "").trim();
    if (!USERNAME.test(username)) throw new Refusal(400, "Username-ul are 3–20 de caractere: litere fără diacritice, cifre, punct, cratimă sau _.");
    if (isOfficial(username)) throw new Refusal(409, "Username-ul e rezervat. Alege altul.");
    checkPassword(body.password, username);
    await limit(env, `signup:${address}`, 20, 60 * MINUTE);
    const taken = await env.DB.prepare("SELECT 1 FROM users WHERE username = ?").bind(username).first();
    if (taken) throw new Refusal(409, "Username-ul e deja luat.");
    const name = cleanName(body.name) || username, refusal = nameKey(name) === nameKey(username) ? null : await nameRefusal(env.DB, name, "cont nou", env.ADMIN_ID);
    if (refusal) throw new Refusal(409, refusal);
    const user = {
      id: crypto.randomUUID(), username, name, char: isChar(body.char) ? body.char : 0,
      created_at: Date.now(), profile_visible: 1, searchable: 1, invisible: 0,
    };
    const password = await env.GUARD.getByName(`user:${username.toLowerCase()}`).hash(body.password);
    const { token, insert } = await newSession(env, user.id);
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id, username, name, char, created_at) VALUES (?, ?, ?, ?, ?)").bind(user.id, username, user.name, user.char, user.created_at),
        env.DB.prepare("INSERT INTO credentials (user_id, password, updated_at) VALUES (?, ?, ?)").bind(user.id, password, user.created_at),
        insert,
      ]);
    } catch (e) {
      if (/UNIQUE/.test(e.message)) throw new Refusal(409, "Username-ul e deja luat."); // două creări în aceeași clipă
      throw e;
    }
    return { user: profileOf(user, env), cookie: cookie(url, token, SESSION_MS) };
  },

  async "POST /api/account/login"({ body, session, env, url, address }) {
    const username = String(body.username ?? "").trim().toLowerCase(), wrong = new Refusal(401, "Username sau parolă greșită.");
    if (!USERNAME.test(username) || typeof body.password !== "string" || body.password.length > PASSWORD.max) throw wrong;
    // De la aceeași adresă, puține încercări pe cont; în total pe cont, mai multe, ca nimeni să nu-l poată bloca ușor pe altul.
    await limit(env, `login:${address}`, 60, 15 * MINUTE);
    await limit(env, `login:${username}:${address}`, 8, 15 * MINUTE);
    await limit(env, `login:${username}`, 100, 60 * MINUTE);
    const row = await env.DB.prepare("SELECT u.*, c.password FROM users u JOIN credentials c ON c.user_id = u.id WHERE u.username = ?").bind(username).first();
    const right = await env.GUARD.getByName(`user:${username}`).verify(body.password, row?.password ?? NOBODY);
    if (!row || !right) throw wrong;
    await env.GUARD.getByName(`login:${username}:${address}`).clear();
    if (row.suspended_at) throw new Refusal(403, SUSPENDED);
    if (row.temp_until && row.temp_until < Date.now()) throw new Refusal(403, "Parola temporară a expirat. Cere alta administratorului.");
    const { token, insert } = await newSession(env, row.id, row.temp_until ?? undefined);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessions WHERE id = ? OR (user_id = ? AND expires_at < ?)").bind(session?.session ?? "", row.id, Date.now()),
      insert,
    ]);
    return { user: profileOf(row, env), cookie: cookie(url, token, SESSION_MS) };
  },

  async "POST /api/account/logout"({ session, env, url }) {
    if (session) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(session.session).run();
    return { user: null, cookie: cookie(url, "", 0) };
  },

  async "PATCH /api/account"({ body, session, env }) {
    const next = {
      ...session,
      name: body.name === undefined ? session.name : cleanName(body.name),
      char: body.char === undefined ? session.char : body.char,
      profile_visible: Number(body.privacy?.visible ?? session.profile_visible),
      searchable: Number(body.privacy?.searchable ?? session.searchable),
      invisible: Number(body.privacy?.invisible ?? session.invisible),
    };
    if (!next.name) throw new Refusal(400, "Numele nu poate fi gol.");
    const refusal = next.name === session.name ? null : await nameRefusal(env.DB, next.name, session.id, env.ADMIN_ID);
    if (refusal) throw new Refusal(409, refusal);
    if (!isChar(next.char) || ![next.profile_visible, next.searchable, next.invisible].every((v) => v === 0 || v === 1)) throw new Refusal(400, "Date invalide.");
    await env.DB.prepare("UPDATE users SET name = ?, char = ?, profile_visible = ?, searchable = ?, invisible = ? WHERE id = ?")
      .bind(next.name, next.char, next.profile_visible, next.searchable, next.invisible, session.id).run();
    if (body.privacy?.invisible !== undefined) await env.SOCIAL.getByName("all").hide(session.id, Boolean(next.invisible));
    return { user: profileOf(next, env) };
  },

  /** Parola nouă închide toate celelalte sesiuni. */
  async "POST /api/account/password"({ body, session, env, url }) {
    checkPassword(body.next, session.username);
    if (typeof body.current !== "string" || body.current.length > PASSWORD.max) throw new Refusal(403, "Parola actuală nu e corectă.");
    await limit(env, `password:${session.id}`, 8, 15 * MINUTE);
    const guard = env.GUARD.getByName(`user:${session.username.toLowerCase()}`);
    const { password } = await env.DB.prepare("SELECT password FROM credentials WHERE user_id = ?").bind(session.id).first();
    if (!(await guard.verify(body.current, password))) throw new Refusal(403, "Parola actuală nu e corectă.");
    const hash = await guard.hash(body.next), { token, insert } = await newSession(env, session.id);
    await env.DB.batch([
      env.DB.prepare("UPDATE credentials SET password = ?, updated_at = ? WHERE user_id = ?").bind(hash, Date.now(), session.id),
      env.DB.prepare("UPDATE users SET temp_until = NULL WHERE id = ?").bind(session.id),
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(session.id),
      insert,
    ]);
    await env.SOCIAL.getByName("all").drop(session.id);
    return { user: profileOf({ ...session, temp_until: null }, env), cookie: cookie(url, token, SESSION_MS) };
  },

  "GET /api/account/stats": ({ session, env }) => readStats(env.DB, session.id),

  "GET /api/account/games": ({ session, env, url }) =>
    readGames(env.DB, session.id, Number(url.searchParams.get("before")) || Number.MAX_SAFE_INTEGER),

  /** Același răspuns pentru o partidă străină și pentru una care nu există. */
  async "GET /api/account/games/:id"({ session, env, url }) {
    const game = await readGame(env.DB, session.id, url.pathname.split("/").at(-1));
    if (!game) throw new Refusal(404, "Partida nu există sau nu ai jucat-o din acest cont.");
    return game;
  },

  "GET /api/account/friends": ({ session, env }) => readFriends(env.DB, session.id),

  "GET /api/account/recent": async ({ session, env }) => ({ people: await readRecent(env.DB, session.id) }),

  async "GET /api/account/search"({ session, env, url }) {
    const text = (url.searchParams.get("q") ?? "").trim().replace(/^@/, "");
    if (!USERNAME.test(text)) throw new Refusal(400, "Scrie cel puțin primele 3 caractere din username.");
    await limit(env, `search:${session.id}`, 60, 15 * MINUTE);
    return { people: await searchUsers(env.DB, session.id, text) };
  },

  "GET /api/account/people/:id": ({ session, env, url }) => readPerson(env.DB, session.id, url.pathname.split("/").at(-1)),

  /** Prietenie și blocare: { act } din social.js. Doar cererile noi sunt limitate; blocarea merge oricând. */
  async "POST /api/account/people/:id"({ body, session, env, url }) {
    const other = url.pathname.split("/").at(-1);
    if (body.act === "add") await limit(env, `add:${session.id}`, 30, 60 * MINUTE);
    const after = await relate(env.DB, session.id, other, body.act, Date.now());
    if (!after) throw new Refusal(400, "Date invalide.");
    // Relația e deja salvată; dacă anunțul nu ajunge, listele se corectează la următoarea deschidere.
    await env.SOCIAL.getByName("all").refresh(session.id, other).catch((e) => console.error("Prezența nu a fost actualizată:", e));
    return { relation: after.relation };
  },
};
const PUBLIC = ["GET /api/account", "POST /api/account/signup", "POST /api/account/login", "POST /api/account/logout"];

const reply = (status, data, setCookie) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", ...(setCookie && { "Set-Cookie": setCookie }) },
});

export async function accounts(request, env, url) {
  const route = `${request.method} ${url.pathname.replace(/\/[0-9a-f-]{36}$/, "/:id")}`, admin = url.pathname.startsWith("/api/account/admin/"), most = admin ? MAX_ADMIN_BODY : MAX_BODY;
  const action = Object.hasOwn(actions, route) ? actions[route] : admin && Object.hasOwn(adminActions, route) ? adminActions[route] : null;
  if (!action) return reply(404, { error: "Pagina nu există." });
  try {
    let body = {};
    if (request.method !== "GET") {
      // Cookie-ul nu ajunge: cererea trebuie să vină chiar din pagina jocului.
      if (request.headers.get("Origin") !== url.origin || !request.headers.get("Content-Type")?.startsWith("application/json")) throw new Refusal(403, "Cerere refuzată.");
      if (Number(request.headers.get("Content-Length")) > most) throw new Refusal(413, "Cerere prea mare.");
      const text = await request.text();
      if (text.length > most) throw new Refusal(413, "Cerere prea mare.");
      try { body = JSON.parse(text); } catch { body = null; }
      if (!body || typeof body !== "object") throw new Refusal(400, "Date invalide.");
    }
    const session = await readSession(request, env, url);
    if (!session && !PUBLIC.includes(route)) throw new Refusal(401, "Sesiunea a expirat. Intră din nou în cont.");
    if (admin && !isAdmin(env, session.id)) throw new Refusal(403, "Doar administratorul are acces aici.");
    // Parola temporară deschide doar schimbarea ei.
    if (session?.temp_until && !PUBLIC.includes(route) && route !== "POST /api/account/password") throw new Refusal(403, "Alege întâi o parolă nouă.");
    const { cookie: setCookie, ...data } = await action({ body, session, env, url, address: addressOf(request) });
    return reply(200, data, setCookie);
  } catch (e) {
    if (e instanceof Refusal) return reply(e.status, { error: e.message });
    console.error("Conturi:", e);
    return reply(500, { error: "Conturile nu răspund acum. Poți juca și fără cont." });
  }
}
