// Montarea ecranelor, tranziția, tastatura de pe telefon și utilitare mici de afișare.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
/** Orice text venit de la jucători sau de la server trece pe aici înainte de innerHTML. */
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export function html(str) { const t = document.createElement("template"); t.innerHTML = str.trim(); return t.content.firstElementChild; }
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
export const app = $("#app");

/** Repornește o animație CSS dată de o clasă. */
export function replay(el, name) { el.classList.remove(name); void el.offsetWidth; el.classList.add(name); }
export function shake(el, big) { if (calm) return; el.classList.remove("shake", "quake"); replay(el, big ? "quake" : "shake"); }

let current = null;
export const screen = () => current;

/**
 * Pune un ecran nou peste cel vechi. `build(ctx)` întoarce, opțional, funcția care îl actualizează pe loc.
 * Un ecran deja montat nu se reconstruiește: așa rămân neatinse tastarea și animațiile.
 */
export function mount(id, name, build, cut) {
  const prev = current;
  prev?.cleanup.forEach((f) => f());
  document.activeElement?.blur?.();
  const el = html(`<section class="screen s-${name}"></section>`);
  const cleanup = [];
  const ctx = {
    el,
    $: (s) => $(s, el), $$: (s) => $$(s, el),
    after(ms, f) { const t = setTimeout(f, ms); cleanup.push(() => clearTimeout(t)); },
    raf(f) {
      let id, last = performance.now();
      const loop = (t) => { const dt = clamp((t - last) / 1000, 0, 0.1); last = t; if (f(dt) !== false) id = requestAnimationFrame(loop); };
      id = requestAnimationFrame(loop);
      cleanup.push(() => cancelAnimationFrame(id));
    },
    on(type, sel, f) { el.addEventListener(type, (e) => { const m = e.target.closest(sel); if (m && el.contains(m)) f(m, e); }); },
  };
  current = { id, name, el, cleanup };
  app.dataset.screen = name;
  app.append(el);
  current.update = build(ctx);
  if (!prev) return;
  prev.el.inert = true;
  if (cut || calm) prev.el.remove();
  else wipe(prev.el, el);
}

/** Trei benzi diagonale trec peste ecran; schimbul se face sub ele. Opacitate, nu visibility: un câmp focalizat rămâne focalizat. */
function wipe(old, next) {
  const bands = html('<div class="wipe" aria-hidden="true"><i></i><i></i><i></i></div>');
  app.append(bands);
  next.style.opacity = 0;
  next.style.pointerEvents = "none";
  setTimeout(() => { next.style.opacity = next.style.pointerEvents = ""; old.remove(); }, 250);
  setTimeout(() => bands.remove(), 770);
}

/** Aduce o listă la starea dată, refăcând doar elementele schimbate. Cele noi după prima afișare apar fără animație. */
export function sync(list, items) {
  const first = !list.childElementCount;
  items.forEach((str, i) => {
    const old = list.children[i];
    if (old?.source === str) return;
    const node = html(str);
    node.source = str;
    if (!first) node.classList.add("still");
    if (old) old.replaceWith(node);
    else list.append(node);
  });
  while (list.childElementCount > items.length) list.lastElementChild.remove();
}

/** Numără de la o valoare la alta. */
export function count(el, to, ms = 900, from = Number(el.textContent) || 0) {
  if (calm || from === to) { el.textContent = to; return; }
  const t0 = performance.now();
  (function step(t) { const k = clamp((t - t0) / ms, 0, 1); el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); })(t0);
}

/** Micșorează textul până încape pe un rând; dacă nici la minimum nu încape, îl lasă să se rupă. Se reface după încărcarea fontului. */
export function fitText(el, max, min, width) {
  const run = () => {
    el.style.whiteSpace = "nowrap";
    let px = max;
    do el.style.fontSize = `${px}px`; while ((px -= 2) >= min && el.scrollWidth > width());
    if (el.scrollWidth > width()) el.style.whiteSpace = "";
  };
  run();
  document.fonts.ready.then(run);
}

// Pe iPhone tastatura acoperă pagina: aplicația ocupă doar ce rămâne vizibil.
const view = window.visualViewport;
function fitViewport() {
  if (!view || innerWidth >= 600) return;
  app.style.setProperty("--vh", `${view.height}px`);
  app.style.top = `${view.offsetTop}px`;
}
view?.addEventListener("resize", fitViewport);
view?.addEventListener("scroll", fitViewport);
addEventListener("focusin", () => setTimeout(fitViewport, 60));
addEventListener("focusout", () => setTimeout(fitViewport, 60));
fitViewport();
