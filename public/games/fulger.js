// Fulger: o categorie la cinci secunde, după ceasul serverului. Câmpul e același de la prima la ultima, ca tastatura să rămână deschisă.
import { FLASH_MS, MAX_ANSWER } from "../shared/rules.js";
import { on } from "../arcade.js";
import { ICON } from "../art.js";
import { EXIT } from "../flat.js";
import { face, guy3d, hop } from "../guy3d.js";
import { clamp, esc, replay } from "../ui.js";
import { RULE, catOf, rivals, roundsUI, summaryOf } from "./rounds.js";

export const OPTIONS = { rounds: RULE.rounds, difficulty: RULE.difficulty };
export const summary = summaryOf(OPTIONS);

const SKIN = ["#ff6a1a", "#2f6bff", "#c6ff1a", "#7a4dff", "#10b892", "#ff5fa8", "#ffd21a"];

export const create = (kit) => roundsUI(kit, (t) => ({
  play: "flash",
  from: (i) => i * FLASH_MS,
  screens: {
    flash(ctx) {
      const { categories, startedAt } = t.state, player = t.self(), watching = !player?.inRound, end = categories.length * FLASH_MS;
      ctx.el.classList.add("ecran");
      ctx.el.innerHTML = `<div class="plansa" style="${on("#7a4dff")}"><header class="bord">${EXIT}<div class="pasi" aria-hidden="true">${"<i></i>".repeat(categories.length)}</div><strong class="tt" role="timer"></strong></header>
        <div class="ce"><b class="gros"></b><p class="tt"></p></div>${player ? guy3d(player.char, "happy", { size: "mid", look: [-0.6, 0.4] }) : ""}</div><div class="fitil"><i></i></div>
        ${watching ? '<p class="nota">Runda e în curs. Intri la următoarea.</p>' : `<form class="scrie" autocomplete="off"><input maxlength="${MAX_ANSWER}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="enter" /></form>`}<div class="rivali"></div><p class="sr" role="status"></p>`;
      const board = ctx.$(".plansa"), what = ctx.$(".ce"), big = ctx.$(".gros"), name = ctx.$(".ce p"), steps = ctx.$$(".pasi i"), timer = ctx.$("[role=timer]"), fuse = ctx.$(".fitil i"), input = ctx.$("input"), g = ctx.$(".plansa .g"), said = ctx.$("[role=status]");
      const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
      let step = -1, hurry = false;

      const turn = (k) => {
        if (step >= 0 && !watching) t.sendAnswers(); // ce s-a scris la categoria închisă pleacă acum
        step = k;
        const cat = catOf(categories[k]);
        board.style.cssText = on(SKIN[k % SKIN.length]);
        name.innerHTML = `${ICON[cat.id]}${esc(cat.label)}`;
        steps.forEach((s, i) => { s.className = i < k ? "gata" : i === k ? "acum" : ""; });
        if (input) { input.value = t.draft.answers[cat.id] ?? ""; input.setAttribute("aria-label", cat.one); }
        said.textContent = `${cat.label}, litera ${t.state.letters?.[cat.id] ?? ""}`;
        replay(what, "nou");
        if (g) { hop(g); face(g, "shout", 700); }
      };

      if (input) {
        const focus = () => input.focus({ preventScroll: true });
        ctx.after(60, focus);
        // iPhone-ul deschide tastatura doar la o atingere: oriunde pe ecran e bine.
        ctx.on("click", ".ecran", (_, e) => { if (!e.target.closest(".exit")) focus(); });
        ctx.on("submit", "form", (_, e) => e.preventDefault());
        ctx.on("input", "input", () => {
          if (step < 0) return;
          t.draft.answers[categories[step]] = input.value;
          t.draft.at[categories[step]] = Math.round(t.serverNow() - startedAt);
          t.saveSoon(250);
        });
      }
      const update = rivals(t, ctx.$(".rivali"));
      update();

      ctx.raf(() => {
        const now = t.serverNow() - startedAt, over = now >= end || t.state.phase === "collecting";
        if (now >= 0 && Math.min(categories.length - 1, Math.floor(now / FLASH_MS)) !== step) turn(Math.min(categories.length - 1, Math.floor(now / FLASH_MS)));
        const left = over ? 0 : step < 0 ? -now : FLASH_MS - (now % FLASH_MS), rush = !over && step >= 0 && left < 1700;
        setText(big, step < 0 ? String(Math.min(3, Math.ceil(left / 1000))) : t.state.letters?.[categories[step]] ?? "");
        if (step < 0) setText(name, "Șapte categorii, câte cinci secunde");
        setText(timer, step < 0 ? "" : String(Math.ceil(left / 1000)));
        fuse.style.setProperty("--k", step < 0 ? 1 : clamp(left / FLASH_MS, 0, 1));
        if (input) {
          input.readOnly = over;
          const hint = over ? "Se adună răspunsurile" : document.activeElement !== input ? "Atinge aici și scrie" : step < 0 ? "Pregătește-te" : catOf(categories[step]).one;
          if (input.placeholder !== hint) input.placeholder = hint;
        }
        if (rush === hurry) return;
        hurry = rush;
        ctx.el.classList.toggle("grabit", rush);
        if (g) face(g, rush && !input?.value ? "worry" : "happy");
      });
      return update;
    },
  },
}));
