import { DurableObject } from "cloudflare:workers";
import { renderSVG } from "uqr";
import { accounts, accountOf, addressOf } from "./accounts.js";
import { browse, clash, find, sizes } from "./library.js";
import { nameRefusal } from "./names.js";
import { hashPassword, verifyPassword } from "./password.js";
import { INVITE_MS, Social } from "./hub.js";
import { saveGame } from "./history.js";
import { saveReport } from "./reports.js";
import { command, conclude, createRoom, isExpired, join, mayReact, nextWake, present, privateState, publicState, reportOf, seatOf, setOffline, tick } from "./game.js";
import { MAX_PLAYERS, REACTIONS, cleanName } from "../public/shared/rules.js";
import { playable } from "../public/shared/games.js";
import { WORDS, readWords, saveProposals } from "./words.js";

export { Social };

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_SOCKETS = 30;
const MAX_MESSAGE = 4096;
const SWEEP_MS = 30_000;
const STALE_MS = 45_000; // clientul trimite „ping” la 10 s
const GIVE_UP_MS = 7 * 24 * 3600_000; // cât încercăm să scriem o partidă în D1
const REACT_MS = 900; // între două reacții ale aceluiași jucător
const REPORTS = [40, 3600_000]; // raportări pe oră de la o adresă; prietenii din aceeași casă o împart

// Coduri de închidere după care clientul nu mai încearcă reconectarea.
const REFUSED = 4003;
const RENAME = 4005; // numele nu e disponibil: aplicația cere altul
const GONE = 4004;
const REPLACED = 4001;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/rooms" && request.method === "POST") {
      // Fără joc, camera îl așteaptă din lobby; aplicațiile dinainte de alegerea jocului nu trimit nimic și joacă Clasic.
      const { mode = "classic", party = false } = (await request.json().catch(() => null)) ?? {};
      if (mode !== null && !playable(mode)) return new Response("Jocul ăsta vine în curând.", { status: 400 });
      for (let i = 0; i < 5; i++) {
        const bytes = crypto.getRandomValues(new Uint8Array(6));
        const code = [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
        if (await env.ROOMS.getByName(code).create(code, party === true ? null : mode, party === true)) return Response.json({ code });
      }
      return new Response("Încearcă din nou.", { status: 503 });
    }
    if (/^\/api\/account(\/|$)/.test(url.pathname)) return accounts(request, env, url);
    if (url.pathname === "/api/live") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
      const user = await accountOf(request, env, url);
      if (!user) return new Response(null, { status: 401 });
      return env.SOCIAL.getByName("all").fetch("https://social/", { headers: { Upgrade: "websocket", "X-User": user.id, "X-Invisible": String(user.invisible) } });
    }
    if (url.pathname === "/sw.js") {
      // Versiunea publicării intră în service worker, deci telefoanele află singure că există una nouă.
      const file = await env.ASSETS.fetch(url);
      return new Response(`const VERSION = ${JSON.stringify(env.VERSION.id)};\n${await file.text()}`, {
        headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-cache" },
      });
    }
    const [, code, action] = url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})\/(ws|qr\.svg)$/) || [];
    if (action === "ws") {
      if (request.headers.get("Upgrade") !== "websocket") return new Response(null, { status: 426 });
      // Camera primește doar adresa și ID-ul contului, verificat aici; cookie-ul de sesiune nu ajunge la ea.
      const headers = new Headers(request.headers), user = await accountOf(request, env, url);
      headers.delete("Cookie");
      headers.delete("X-User");
      if (user) headers.set("X-User", user.id);
      headers.set("X-Address", addressOf(request));
      return env.ROOMS.getByName(code).fetch(new Request(request, { headers }));
    }
    if (action === "qr.svg") {
      return new Response(renderSVG(`${url.origin}/?room=${code}`), {
        headers: { "Content-Type": "image/svg+xml", "Cache-Control": "max-age=3600" },
      });
    }
    return new Response("Pagina nu există.", { status: 404 });
  },
};

/** Aplicațiile instalate înainte de M7.2 știu doar primele zece personaje și s-ar opri la restul. De scos după ce se actualizează toate. */
const legacy = (state) => JSON.parse(JSON.stringify(state, (key, value) => (key === "char" ? value % 10 : value)));

/** Aplicațiile dinainte de M8 știu doar Clasic, cele dinainte de M8.2 nu știu votul din Maraton, iar jocurile de eliminare au venit cu M9, Telepatie, Lanț și Licitația cu M10, Cucerește alfabetul și Ghicește cu M11, Party cu M12. La reîncărcare o primesc pe cea nouă. */
const outdated = ({ mode, party }, v = 0) => v < (party ? 8 : { classic: 0, fulger: 3, unic: 3, maraton: 4, bomba: 5, supravietuire: 5, ultimul: 5, alfabet: 7, ghiceste: 7 }[mode] ?? (mode ? 6 : 3));
const OUTDATED = "Închide și redeschide aplicația ca să primești jocurile noi.";

/** O cameră = un Durable Object. Aici sunt doar conexiunile, salvarea și alarma; regulile sunt în game.js. */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get("room")) ?? null;
      this.alarmAt = await ctx.storage.getAlarm();
      this.unsaved = await ctx.storage.list({ prefix: "game:" }); // partide încheiate, până confirmă D1; trăiesc și după cameră
      this.retryAt = 0;
      if (this.room) {
        this.room.saves ??= []; // cameră deschisă înainte de istoric
        if (this.room.mode === undefined) this.room.mode = "classic"; // și înainte de alegerea jocului
        this.room[WORDS] = await ctx.storage.get("words");
      }
      if (this.room && this.syncPresence()) this.commit();
    });
  }

  create(code, mode, party) {
    if (this.room) return false;
    this.room = createRoom(code, Date.now(), mode, party);
    this.commit();
    return true;
  }

  fetch(request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ at: Date.now(), user: request.headers.get("X-User"), address: request.headers.get("X-Address") });
    if (!this.room) server.close(GONE, "Camera nu există sau a expirat.");
    else if (this.ctx.getWebSockets().length > MAX_SOCKETS) server.close(REFUSED, "Prea multe conexiuni.");
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    if (!this.room) return ws.close(GONE, "Camera a expirat.");
    let msg;
    try {
      if (typeof data !== "string" || data.length > MAX_MESSAGE) throw 0;
      msg = JSON.parse(data);
      if (!msg || typeof msg !== "object") throw 0;
    } catch {
      return ws.close(REFUSED, "Mesaj invalid.");
    }
    const now = Date.now();
    const { id, user, address } = ws.deserializeAttachment();

    if (msg.t === "join") {
      if (id || ws.joining) return;
      if (outdated(this.room, msg.v)) return ws.close(REFUSED, OUTDATED); // fără loc în cameră, altfel ar rămâne în partidă un jucător absent
      const refused = msg.v >= 4 ? RENAME : REFUSED; // aplicația veche nu știe codul care cere alt nume
      // Cine revine pe locul lui cu același nume nu mai e verificat: reconectarea nu depinde de baza de date.
      if (!this.room.players.some((p) => p.token === msg.token && p.name === cleanName(msg.name))) {
        ws.joining = true;
        const refusal = await nameRefusal(this.env.DB, cleanName(msg.name), user, this.env.ADMIN_ID).catch((e) => {
          console.error("Numele nu a putut fi verificat:", e);
          return "Numele nu poate fi verificat acum. Încearcă din nou.";
        });
        ws.joining = false;
        if (refusal) return ws.close(refused, refusal);
        if (!this.room) return ws.close(GONE, "Camera a expirat.");
        if (ws.readyState !== WebSocket.OPEN) return;
      }
      const res = join(this.room, msg.token, msg.name, now, msg.look, user);
      if (res.error) return ws.close(res.name ? refused : REFUSED, res.error);
      for (const other of this.ctx.getWebSockets()) {
        if (other.deserializeAttachment().id !== res.id) continue;
        other.serializeAttachment({ at: now });
        other.close(REPLACED, "Jocul a fost deschis în altă filă.");
      }
      ws.serializeAttachment({ id: res.id, at: now, address, v: msg.v });
      this.send(ws, { t: "welcome", id: res.id, seq: this.room.seq, answers: this.room.answers?.[res.id] || {} });
      return this.commit();
    }

    if (!id) return;
    if (msg.t === "react") return this.react(ws, id, msg, now);
    if (msg.t === "invite") return this.invite(ws, id, msg.user, now);
    if (msg.t === "report") return this.flag(ws, reportOf(this.room, id, msg, now), address, now);
    const res = command(this.room, id, msg, now);
    if (msg.t === "leave") {
      ws.serializeAttachment({ at: now });
      ws.close(1000);
    }
    if (res?.error) this.send(ws, { t: "error", message: res.error });
    if (res?.reply) this.send(ws, res.reply);
    if (res?.cast) for (const other of this.ctx.getWebSockets()) if (other !== ws && other.deserializeAttachment().id) this.send(other, res.cast);
    this.commit(!res?.quiet);
  }

  webSocketClose(ws) {
    try { ws.close(); } catch { /* deja închis */ }
    if (this.room && this.syncPresence(ws)) this.commit();
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }

  alarm() {
    this.alarmAt = null;
    const now = Date.now();
    if (!this.room) {
      this.saveGames();
      return this.schedule();
    }
    for (const ws of this.ctx.getWebSockets()) {
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(seen, ws.deserializeAttachment().at) > STALE_MS) ws.close(1001);
    }
    const presence = this.syncPresence();
    if (isExpired(this.room, now)) {
      conclude(this.room, now);
      this.queueGames();
      return this.destroy();
    }
    if (tick(this.room, now) || presence) this.commit();
    else {
      this.saveGames();
      this.schedule();
      this.saveProposals();
    }
  }

  /** Reacțiile trec direct la toți, fără să atingă starea camerei; cele prea dese se pierd. */
  react(ws, id, { r, to }, now) {
    const seat = ws.deserializeAttachment();
    if (!mayReact(this.room, id) || !Object.hasOwn(REACTIONS, r) || now - (seat.reacted ?? 0) < REACT_MS) return;
    ws.serializeAttachment({ ...seat, reacted: now });
    for (const other of this.ctx.getWebSockets()) if (other.deserializeAttachment().id) this.send(other, { t: "react", id, r, to: to !== id && seatOf(this.room, to)?.id });
  }

  /** Cheamă un prieten în lobby. Camera ține minte pe cine a chemat, ca aceeași invitație să nu plece de două ori. */
  async invite(ws, id, user, now) {
    const { room } = this, from = seatOf(room, id), answer = (state) => this.send(ws, { t: "invited", user, state });
    if (!from?.user || !/^[0-9a-f-]{36}$/.test(user) || room.phase !== "lobby") return;
    if (present(room).some((p) => p.user === user)) return answer("here");
    if (present(room).length >= MAX_PLAYERS) return answer("full");
    const invites = (room.invites ??= {}), old = invites[user];
    if (old && now - old.at < INVITE_MS) return answer(old.no ? "declined" : "sent");
    invites[user] = { by: id, at: now };
    let state = "offline";
    try {
      state = await this.env.SOCIAL.getByName("all").invite({ id: from.user, name: from.name, char: from.char }, user,
        { code: room.code, players: present(room).length, max: MAX_PLAYERS, mode: room.mode, settings: room.party ? null : room.settings, party: Boolean(room.party) });
    } catch (e) { console.error("Invitația nu a plecat:", e); }
    if (state !== "sent") delete invites[user];
    if (this.room) this.commit(false);
    answer(state);
  }

  /** Raportarea unui răspuns din dicționar merge în D1 pe lângă joc: nu schimbă camera și nu trimite nimic celorlalți. */
  async flag(ws, report, address, now) {
    let state = "failed";
    try {
      if (report) state = await this.env.GUARD.getByName(`report:${address}`).take(...REPORTS) ? "limit" : await saveReport(this.env.DB, report, now);
    } catch (e) { console.error("Raportarea nu a fost salvată:", e); }
    this.send(ws, { t: "reported", state });
  }

  declined(user) {
    const invite = this.room?.invites?.[user];
    if (!invite || invite.no) return;
    invite.no = true;
    this.commit(false);
    for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment().id === invite.by) this.send(ws, { t: "invited", user, state: "declined" });
  }

  /** De ce nu se mai poate intra, sau null. */
  refusal() {
    if (!this.room) return "Camera nu mai există.";
    return present(this.room).length >= MAX_PLAYERS ? "Camera s-a umplut între timp." : null;
  }

  /** Spune hub-ului cine e în cameră și dacă se joacă, doar când se schimbă ceva și doar pentru conturi. */
  report() {
    const users = this.room ? [...new Set(present(this.room).filter((p) => p.user && p.offlineSince == null).map((p) => p.user))] : [];
    const run = this.room?.party?.run, playing = Boolean(this.room) && (run ? !run.over : !["lobby", "finished"].includes(this.room.phase)), told = users.length ? `${playing} ${users}` : "";
    if (told === (this.told ?? this.room?.told ?? "")) return;
    this.told = told;
    if (this.room) this.room.told = told;
    this.env.SOCIAL.getByName("all").room(this.code ??= this.room.code, playing, users).catch((e) => {
      console.error("Prezența nu a fost anunțată:", e);
      this.told = false; // se reia la următoarea schimbare
    });
  }

  /** Marchează ca deconectați jucătorii fără nicio conexiune deschisă. */
  syncPresence(closing) {
    const open = this.ctx.getWebSockets().filter((ws) => ws !== closing && ws.readyState === WebSocket.OPEN);
    const ids = new Set(open.map((ws) => ws.deserializeAttachment().id));
    let changed = false;
    for (const p of this.room.players) {
      if (!ids.has(p.id)) changed = setOffline(this.room, p.id, Date.now()) || changed;
    }
    return changed;
  }

  commit(broadcast = true) {
    this.queueGames();
    this.report();
    this.ctx.storage.put("room", this.room);
    this.saveGames();
    this.schedule();
    this.saveProposals();
    this.refreshWords();
    if (!broadcast) return;
    const state = publicState(this.room, Date.now());
    for (const ws of this.ctx.getWebSockets()) {
      const { id, v } = ws.deserializeAttachment();
      if (id && outdated(this.room, v)) ws.close(REFUSED, OUTDATED);
      else if (id) this.send(ws, { ...(v ? state : legacy(state)), ...privateState(this.room, id) });
    }
  }

  /** Propunerile rămân în cameră până confirmă stocarea permanentă; dacă eșuează, reîncercăm la următoarea salvare. */
  async saveProposals() {
    const batch = [...this.room.proposals];
    if (!batch.length || this.saving) return;
    this.saving = true;
    try {
      await saveProposals(this.env.DB, batch, Date.now());
      if (!this.room) return;
      this.room.proposals = this.room.proposals.filter((p) => !batch.includes(p));
      this.ctx.storage.put("room", this.room);
    } catch (e) {
      console.error("Propunerile nu au fost salvate:", e);
    } finally {
      this.saving = false;
    }
  }

  /**
   * Dicționarul administrat al rundei, recitit la fiecare fază nouă, pe lângă joc. Rămâne și în stocare: camera se poate trezi chiar când se dau punctele.
   * Dacă D1 nu răspunde, runda se judecă după ce știa camera.
   */
  async refreshWords() {
    const { room } = this, at = `${room.seq} ${room.phase} ${room.rerolls ?? ""}`;
    if (at === this.wordsAt) return;
    this.wordsAt = at;
    try {
      const words = await readWords(this.env.DB, [...new Set([...room.categories, ...(room.options ?? []), ...(room.pool ?? [])])]), old = room[WORDS];
      if (this.room !== room || at !== this.wordsAt) return;
      room[WORDS] = words;
      if (old?.version !== words.version || Object.keys(words.words).join() !== Object.keys(old.words).join()) this.ctx.storage.put("words", words);
    } catch (e) {
      console.error("Dicționarul administrat nu a fost citit:", e);
    }
  }

  /** Mută partidele încheiate din cameră în coada de salvat; scrierile din aceeași clipă ajung pe disc împreună. */
  queueGames() {
    for (const game of this.room.saves.splice(0)) {
      this.unsaved.set(`game:${game.id}`, game);
      this.ctx.storage.put(`game:${game.id}`, game);
    }
  }

  /** Scrie în D1 fără să țină jocul în loc. La eșec reîncearcă din ce în ce mai rar: după 5 s, apoi cel mult la 30 de minute. */
  async saveGames() {
    const now = Date.now();
    if (!this.unsaved.size || this.savingGames || now < this.retryAt) return;
    this.savingGames = true;
    const oldest = Math.min(...[...this.unsaved.values()].map((g) => g.endedAt));
    this.retryAt = now + Math.min(30 * 60_000, Math.max(5000, (now - oldest) / 2));
    try {
      for (const [key, game] of this.unsaved) {
        try {
          await saveGame(this.env.DB, game);
        } catch (e) {
          console.error("Partida nu a fost salvată:", e);
          if (now - game.endedAt < GIVE_UP_MS) continue;
        }
        this.unsaved.delete(key);
        this.ctx.storage.delete(key);
      }
      if (!this.unsaved.size) this.retryAt = 0;
      if (!this.room && !this.unsaved.size) await this.ctx.storage.deleteAll();
    } finally {
      this.savingGames = false;
    }
  }

  /** O singură alarmă; una mai devreme decât e nevoie rămâne, ca să nu scriem la fiecare mesaj. */
  schedule() {
    let at = this.room ? nextWake(this.room) : Infinity;
    if (this.room?.emptySince === null) at = Math.min(at, Date.now() + SWEEP_MS);
    if (this.unsaved.size) at = Math.min(at, Math.max(this.retryAt, Date.now() + 5000)); // și cât o scriere e încă în curs
    if (at === Infinity) return;
    if (this.alarmAt != null && this.alarmAt <= at) return;
    this.alarmAt = at;
    this.ctx.storage.setAlarm(at);
  }

  send(ws, msg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* se închide; webSocketClose se ocupă */ }
  }

  async destroy() {
    this.code = this.room.code;
    this.told ??= this.room.told;
    this.room = null;
    this.report();
    for (const ws of this.ctx.getWebSockets()) ws.close(GONE, "Camera a expirat.");
    await this.ctx.storage.deleteAlarm();
    this.alarmAt = null;
    if (!this.unsaved.size) return this.ctx.storage.deleteAll();
    await this.ctx.storage.delete(["room", "words"]);
    this.saveGames();
    this.schedule();
  }
}

/** Propunerile strânse înainte de M8.2; panoul le mută în D1 (admin.js), unde ajung direct toate cele noi. */
export class Proposals extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS proposals (
      category TEXT, id TEXT, name TEXT, created_at INTEGER, PRIMARY KEY (category, id))`);
  }

  list() { return this.ctx.storage.sql.exec("SELECT category, id, name FROM proposals").toArray(); }

  clear() { this.ctx.storage.sql.exec("DELETE FROM proposals"); }
}

/** Numără încercările pentru o cheie (adresă, cont) și calculează parolele: aici un apel are 30 s de CPU, nu 10 ms ca în Worker-ul Free. */
export class Guard extends DurableObject {
  /** Întoarce 0 dacă încercarea e permisă, altfel câte milisecunde mai sunt de așteptat. */
  async take(max, ms) {
    const now = Date.now();
    let { count, until } = (await this.ctx.storage.get("tries")) ?? { count: 0, until: 0 };
    if (now >= until) {
      count = 0;
      until = now + ms;
      this.ctx.storage.setAlarm(until);
    }
    if (count >= max) return until - now;
    this.ctx.storage.put("tries", { count: count + 1, until });
    return 0;
  }

  async clear() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  alarm() { return this.clear(); }

  hash(password) { return hashPassword(password); }

  verify(password, stored) { return verifyPassword(password, stored); }

  browseWords(...args) { return browse(...args); }
  findWord(...args) { return find(...args); }
  clashWord(...args) { return clash(...args); }
  sizesOf(cats) { return sizes(cats); }
}
