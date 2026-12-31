// Votul secret al categoriei, la Maraton și la jocurile de eliminare: trei benzi cât ecranul, din care cea câștigătoare devine planșa rundei.
import { DOMAINS } from "../shared/categories.js";
import { on } from "../arcade.js";
import { ICON } from "../art.js";
import { EXIT } from "../flat.js";
import { guy3d } from "../guy3d.js";
import { esc, html, replay } from "../ui.js";

// Culoarea domeniului; dacă două propuneri sunt din același, a doua ia prima culoare liberă.
export const COLOR = { original: "#ff6a1a", geografie: "#2f6bff", sport: "#10b892", filme: "#7a4dff", muzica: "#ff5fa8", mancare: "#ffd21a", natura: "#c6ff1a", branduri: "#ff3b30", gaming: "#a47bff", obiecte: "#19c9e8", amuzante: "#ff9a78" };

/** `t`: ce dă jocul (state, send, infoOf, serverNow, secondsLeft, route și, opțional, tag(p): ce apare sub fiecare votant); `times`: BALLOT sau CHOICE. */
export function ballotUI(t, times) {
  /** Culorile propunerilor, aceleași la vot și în rundă. */
  const colors = () => (t.state.options ?? []).reduce((all, id) => {
    const own = COLOR[t.infoOf(id).domain];
    return { ...all, [id]: own && !Object.values(all).includes(own) ? own : Object.values(COLOR).find((c) => !Object.values(all).includes(c)) };
  }, {});
  /** Cât de mare încape numele pe bandă: cuvântul cel mai lung pe un rând, totul pe cel mult trei. */
  const sizeOf = (label) => Math.min(label.length > 20 ? 6.6 : 8.2, 70 / Math.max(...label.split(" ").map((w) => w.length))).toFixed(1);
  const picture = ({ art }) => `<img src="/img/obj/${art}.webp" alt="" decoding="async">`;
  /** Cât se votează și cât se vede rezultatul; numărătoarea e deja în ecranul rundei. */
  const choosing = () => t.state.phase === "choosing" || (t.state.phase === "playing" && Boolean(t.state.choice) && t.serverNow() < t.state.startedAt - times.ready);

  /** Votul secret: trei benzi cât ecranul. Rezultatul rămâne pe aceleași benzi, apoi cea câștigătoare se întinde peste ecranul rundei. */
  function choose(ctx) {
    ctx.el.classList.add("ecran");
    ctx.el.innerHTML = `<header class="bord">${EXIT}<h1 class="tt"></h1><strong class="tt" role="timer"></strong></header><div class="fitil"><i></i></div><div class="optiuni"></div><div class="votanti"></div><p class="nota" role="status"></p><div class="bara"><button class="altele"></button></div>`;
    const title = ctx.$("h1"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fitil i"), field = ctx.$(".optiuni"), voters = ctx.$(".votanti"), said = ctx.$(".nota"), more = ctx.$(".altele");
    let drawn = null, mine = null, shown = null, who = "", closed = false;
    const pick = (i) => { if (t.state.phase === "choosing") { mine = i; t.send("pick", { i, n: t.state.rerolls }); update(); } };
    const update = () => {
      const { options, choice, rerolls, chosen, phase, pick: saved } = t.state, players = t.state.players.filter((p) => !p.watching), plays = players.some((p) => p.id === t.me), open = phase === "choosing" && plays, tint = colors();
      if (drawn !== rerolls) {
        drawn = rerolls;
        mine = saved;
        field.innerHTML = options.map((id, i) => { const c = t.infoOf(id); return `<button class="banda optiune${i % 2 ? " st" : ""}" type="button" data-i="${i}" style="${on(tint[id])};--i:${i}"><span class="fata"><span class="txt"><small>${esc(DOMAINS[c.domain] ?? "")}</small><b class="tt" style="--f:${sizeOf(c.label)}cqw">${esc(c.label)}</b></span>${picture(c)}<i class="bifa">${ICON.check}</i></span></button>`; }).join("");
      }
      ctx.$$(".optiune").forEach((b, i) => { b.setAttribute("aria-pressed", mine === i); b.disabled = !open; });
      ctx.el.classList.toggle("ales", open && mine != null);
      const voted = players.filter((p) => p.online && chosen.includes(p.id)).length, online = players.filter((p) => p.online).length, key = players.map((p) => `${p.id}${p.char}${p.online}${chosen.includes(p.id)}`).join();
      if (who !== key) {
        const before = who;
        who = key;
        voters.style.setProperty("--n", players.length);
        voters.innerHTML = players.map((p) => `<span class="${p.online ? "" : "dus"}${chosen.includes(p.id) ? " votat" : ""}${before && chosen.includes(p.id) && !before.includes(`${p.id}${p.char}${p.online}true`) ? " nou" : ""}">${guy3d(p.char, chosen.includes(p.id) ? "happy" : "calm")}${t.tag?.(p) ?? ""}</span>`).join("");
      }
      more.innerHTML = "<span>Altele</span>";
      more.disabled = !open || !t.state.more;
      more.setAttribute("aria-pressed", mine === "altele");
      title.textContent = choice ? (choice.tie ? "Alege norocul" : "Ați ales") : rerolls ? "Altele" : "Ce jucăm?";
      said.textContent = choice ? (Object.values(choice.counts).some(Boolean) ? t.infoOf(choice.winner).label : "N-a votat nimeni")
        : !plays ? "Doar privești jocul acesta." : `${mine === "altele" ? "Vrei altele. " : mine != null ? "Ai votat, te poți răzgândi. " : "Vot secret. "}${voted} din ${online} au ales`;
      if (!choice || closed) return;
      closed = true;
      // Întâi voturile pe fiecare bandă, apoi cele pierzătoare ies din ecran.
      ctx.el.classList.add("inchis");
      ctx.$$(".optiune").forEach((b, i) => {
        const n = choice.counts[i];
        b.querySelector(".fata").append(html(`<b class="voturi tt" aria-label="${n} voturi">${n}</b>`));
        b.classList.toggle("castiga", options[i] === choice.winner);
      });
      const left = t.state.startedAt - times.ready - t.serverNow();
      ctx.after(Math.max(0, left - times.show + 1150), () => ctx.el.classList.add("iese"));
      ctx.after(Math.max(0, left) + 20, () => t.route());
    };
    ctx.on("click", ".optiune", (b) => pick(Number(b.dataset.i)));
    ctx.on("click", ".altele", () => pick("altele"));
    update();
    ctx.raf(() => {
      const open = t.state.phase === "choosing", left = open ? Math.min(times.ms / 1000, t.secondsLeft()) : 0, whole = Math.ceil(left);
      const text = open ? String(whole) : "";
      if (timer.textContent !== text) timer.textContent = text;
      fuse.style.setProperty("--k", left * 1000 / times.ms);
      const last = open && whole <= 3;
      ctx.el.classList.toggle("grabit", last);
      if (last && whole !== shown) { shown = whole; replay(timer, "bum"); }
    });
    return update;
  }

  return { colors, picture, choosing, choose };
}
