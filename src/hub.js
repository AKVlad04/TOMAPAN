// Prezența și invitațiile: un singur obiect, la care fiecare cont conectat ține un WebSocket în hibernare.
// Nu întreabă nimeni nimic periodic: camerele anunță doar schimbările, iar obiectul le trimite numai prietenilor.
// shortcut: un obiect pentru toată lumea; de împărțit pe grupuri dacă ajung mii de jucători conectați simultan
import { DurableObject } from "cloudflare:workers";
import { friendIds } from "./social.js";

const SWEEP_MS = 120_000;
const STALE_MS = 150_000; // clientul trimite „ping” la 30 s, dar în fundal browserul îl rărește la un minut
const LEAVE_MS = 5000; // un refresh nu îl arată deconectat
const ROOM_MS = 6 * 3600_000; // o cameră care nu a apucat să anunțe că s-a închis
export const INVITE_MS = 60_000;
const MAX_TABS = 6;

export class Social extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.circles = new Map(); // cont → prietenii lui, recitiți din D1 după hibernare
    this.leaving = new Set();
    ctx.blockConcurrencyWhile(async () => { this.rooms = await ctx.storage.list({ prefix: "room:" }); }); // „room:COD” → { playing, users, at }
  }

  // ---------- conexiuni ----------

  async fetch(request) {
    const user = request.headers.get("X-User"), invisible = request.headers.get("X-Invisible") === "1";
    this.circles.delete(user); // o conexiune nouă pornește de la ce e în D1
    const friends = await this.friendsOf(user);
    const tabs = this.tabs(user), here = tabs.length > 0 || this.leaving.has(user);
    if (tabs.length >= MAX_TABS) tabs[0].close(4003, "Prea multe file deschise.");
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [user]);
    server.serializeAttachment({ user, invisible, at: Date.now(), invites: {} });
    this.send([server], { t: "presence", all: true, friends: await this.look(friends) });
    if (!here) await this.announce(user);
    if ((await this.ctx.storage.getAlarm()) == null) this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, data) {
    const me = ws.deserializeAttachment();
    let msg;
    try { msg = JSON.parse(data.slice(0, 500)); } catch { return ws.close(4003, "Mesaj invalid."); }
    if (!["accept", "decline"].includes(msg?.t)) return;
    // Doar camerele de unde a venit chiar acum o invitație: altfel oricine ar putea încerca coduri.
    const at = Object.hasOwn(me.invites, msg.code) && me.invites[msg.code];
    if (!at) return msg.t === "accept" ? this.send([ws], { t: "gone", text: "Invitația nu mai e valabilă." }) : undefined;
    for (const tab of this.tabs(me.user)) {
      const { invites: { [msg.code]: _, ...invites }, ...rest } = tab.deserializeAttachment();
      tab.serializeAttachment({ ...rest, invites });
      if (tab !== ws) this.send([tab], { t: "uninvite", code: msg.code });
    }
    const room = this.env.ROOMS.getByName(msg.code);
    if (msg.t === "decline") return me.invisible ? undefined : room.declined(me.user);
    const error = Date.now() - at > INVITE_MS + 5000 ? "Invitația a expirat." : await room.refusal();
    this.send([ws], error ? { t: "gone", text: error } : { t: "go", code: msg.code });
  }

  webSocketClose(ws) {
    try { ws.close(); } catch { /* deja închis */ }
    this.left(ws);
  }

  webSocketError(ws) { this.webSocketClose(ws); }

  /** Ora plecării se scrie o singură dată, la închiderea ultimei file; prietenii află după câteva secunde, dacă nu s-a întors. */
  left(ws) {
    const { user, invisible, gone, ...rest } = ws.deserializeAttachment();
    if (gone) return;
    ws.serializeAttachment({ user, invisible, ...rest, gone: true });
    if (invisible || this.tabs(user).length) return;
    const seen = Date.now();
    this.ctx.storage.put(`seen:${user}`, seen);
    this.leaving.add(user);
    setTimeout(async () => {
      this.leaving.delete(user);
      if (!this.visible(user)) this.tell(user, { s: "offline", seen });
    }, LEAVE_MS);
  }

  alarm() {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const seen = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (now - Math.max(seen, ws.deserializeAttachment().at) <= STALE_MS) continue;
      ws.close(1001);
      this.left(ws);
    }
    if (this.ctx.getWebSockets().some((ws) => ws.readyState === WebSocket.OPEN)) this.ctx.storage.setAlarm(now + SWEEP_MS);
  }

  tabs(user) { return this.ctx.getWebSockets(user).filter((ws) => ws.readyState === WebSocket.OPEN && !ws.deserializeAttachment().gone); }

  send(sockets, msg) {
    const text = JSON.stringify(msg);
    for (const ws of sockets) try { ws.send(text); } catch { /* se închide */ }
  }

  async friendsOf(user) {
    let list = this.circles.get(user);
    if (!list) this.circles.set(user, list = await friendIds(this.env.DB, user));
    return list;
  }

  // ---------- prezența ----------

  /** Cine e invizibil arată exact ca un om deconectat, cu ora la care a fost văzut ultima dată. */
  visible(user) { return this.tabs(user).some((ws) => !ws.deserializeAttachment().invisible); }

  stateOf(user) {
    if (!this.visible(user)) return "offline";
    const room = [...this.rooms.values()].find((r) => r.users.includes(user) && Date.now() - r.at < ROOM_MS);
    return !room ? "online" : room.playing ? "game" : "lobby";
  }

  async look(users) {
    const seen = new Map(), out = {};
    for (let i = 0; i < users.length; i += 128) for (const [k, v] of await this.ctx.storage.get(users.slice(i, i + 128).map((u) => `seen:${u}`))) seen.set(k, v);
    for (const u of users) { const s = this.stateOf(u); out[u] = s === "offline" ? { s, seen: seen.get(`seen:${u}`) } : { s }; }
    return out;
  }

  async tell(user, state) {
    for (const f of await this.friendsOf(user)) this.send(this.tabs(f), { t: "presence", friends: { [user]: state } });
  }

  /** Despre cineva invizibil nu pleacă niciun mesaj, nici măcar unul care ar repeta „offline”. */
  async announce(user) { if (this.visible(user)) await this.tell(user, { s: this.stateOf(user) }); }

  /** Chemată de o cameră când se schimbă cine e în ea sau când începe ori se termină partida. */
  async room(code, playing, users) {
    const key = `room:${code}`, before = this.rooms.get(key)?.users ?? [];
    if (users.length) {
      const room = { playing, users, at: Date.now() };
      this.rooms.set(key, room);
      this.ctx.storage.put(key, room);
    } else {
      this.rooms.delete(key);
      this.ctx.storage.delete(key);
    }
    for (const u of new Set([...before, ...users])) await this.announce(u);
  }

  async hide(user, invisible) {
    const tabs = this.tabs(user), was = this.visible(user);
    for (const ws of tabs) ws.serializeAttachment({ ...ws.deserializeAttachment(), invisible });
    if (!invisible) return this.announce(user);
    if (!was) return;
    const seen = Date.now();
    this.ctx.storage.put(`seen:${user}`, seen);
    await this.tell(user, { s: "offline", seen });
  }

  /** S-a schimbat o relație. Dacă cel care a făcut-o e invizibil, celălalt află abia când își deschide lista. */
  async refresh(actor, other) {
    this.circles.delete(actor);
    this.circles.delete(other);
    const quiet = this.tabs(actor).some((ws) => ws.deserializeAttachment().invisible);
    for (const u of quiet ? [actor] : [actor, other]) {
      const tabs = this.tabs(u);
      if (tabs.length) this.send(tabs, { t: "presence", all: true, changed: true, friends: await this.look(await this.friendsOf(u)) });
    }
  }

  /** Parola schimbată închide sesiunile; conexiunile lor nu mai pot rămâne deschise. */
  drop(user) { for (const ws of this.tabs(user)) ws.close(1000); }

  // ---------- invitații ----------

  /** Livrează invitația unei camere. Un prieten invizibil dă același răspuns ca unul deconectat. */
  async invite(from, to, room) {
    if (!this.visible(from.id)) return "hidden";
    const state = (await this.friendsOf(from.id)).includes(to) ? this.stateOf(to) : "offline";
    if (state === "offline" || state === "game") return state;
    const tabs = this.tabs(to), now = Date.now();
    for (const ws of tabs) {
      const old = ws.deserializeAttachment();
      const recent = Object.entries(old.invites).filter(([, at]) => now - at < INVITE_MS);
      ws.serializeAttachment({ ...old, invites: { ...Object.fromEntries(recent), [room.code]: now } });
    }
    this.send(tabs, { t: "invite", from, room, ms: INVITE_MS });
    return "sent";
  }
}
