// Panoul de administrare. Se descarcă doar pentru administrator (app.js), iar fiecare cerere e verificată din nou pe server.
import { DOMAINS, LIBRARY } from "./shared/categories.js";
import { REASONS } from "./shared/rules.js";
import { ICON } from "./art.js";
import { X, closeSheet, head, openSheet } from "./arcade.js";
import { guy3d } from "./guy3d.js";
import { many, when } from "./stats.js";
import { $, esc } from "./ui.js";

const TABS = [["proposals", "Propuneri"], ["reports", "Raportări"], ["words", "Dicționar"], ["categories", "Categorii"], ["users", "Conturi"], ["stats", "Statistici"], ["log", "Istoric"]];
const KIND = { inchisa: "Închisă", extinsa: "Extinsă", deschisa: "Deschisă" };
const SOURCE = { baza: "dicționarul de bază", scris: "listă proprie", wikidata: "Wikidata", propunere: "propunere aprobată", manual: "adăugat de tine" };
const ARTS = [...new Set(LIBRARY.map((c) => c.art))].sort();
const FIELD = { name: "Denumire", aliases: "Aliasuri", enabled: "Activ", label: "Denumire", one: "O bucată", domain: "Domeniu", kind: "Validare", art: "Ilustrație", active: "Activă", status: "Stare" };

// Rămân cât e deschisă aplicația: revii în panou unde erai.
let tab = "proposals", cats = null;
const filters = { proposals: { status: "nou", cat: "", min: "", days: "", sort: "", q: "" }, reports: { status: "nou", cat: "" }, words: { cat: "tari-europa", q: "", off: "" }, categories: { domain: "" }, users: { q: "" }, stats: { days: "30" }, log: {} };

export async function panel(ctx, { api, ask, note }) {
  if (!$("#admin-css")) {
    const link = Object.assign(document.createElement("link"), { id: "admin-css", rel: "stylesheet", href: "/admin.css" });
    await new Promise((done) => { link.onload = link.onerror = done; document.head.append(link); });
    if (!ctx.el.isConnected) return;
  }
  ctx.el.innerHTML = `${head("Administrare", 'data-view="settings"')}<nav class="ad-nav" role="tablist" aria-label="Secțiuni">${TABS.map(([id, name]) => `<button role="tab" data-tab="${id}">${name}<i hidden></i></button>`).join("")}</nav><form class="ad-filtre"></form><div class="curge ad-corp"></div><div class="ad-multe" hidden><b></b><button data-bulk="aproba">Aprobă</button><button data-bulk="respinge">Respinge</button></div>`;
  const bar = ctx.$(".ad-filtre"), body = ctx.$(".ad-corp"), bulk = ctx.$(".ad-multe");
  let list = [], picked = new Set(), turn = 0;

  // ---------- piese ----------

  const get = (path, params = {}) => api("GET", `/admin/${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null))}`);
  const post = (path, data) => api("POST", `/admin/${path}`, data);
  const catName = (id) => cats?.find((c) => c.id === id)?.label ?? id;
  const google = (word, cat) => `<a class="ad-g" href="https://www.google.com/search?q=${encodeURIComponent(`${word} ${catName(cat)}`)}" target="_blank" rel="noopener noreferrer">${ICON.search}Google</a>`;
  const options = (all, value) => all.map(([v, text]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(text)}</option>`).join("");
  const select = (name, label, all, value) => `<select name="${name}" aria-label="${label}">${options(all, value)}</select>`;
  const catSelect = (name, value, any) => `<select name="${name}" aria-label="Categoria">${any ? `<option value="">${any}</option>` : ""}${Object.entries(DOMAINS).map(([d, title]) => `<optgroup label="${title}">${options(cats.filter((c) => c.domain === d).map((c) => [c.id, c.label]), value)}</optgroup>`).join("")}</select>`;
  const search = (value, hint) => `<input type="search" name="q" value="${esc(value)}" placeholder="${hint}" aria-label="${hint}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search">`;
  const empty = (text) => `<div class="incarc">${guy3d(6, "happy", { size: "mid" })}<b>${text}</b></div>`;
  const pages = (more) => (more ? '<button class="ad-mult" data-more>Mai multe</button>' : "");
  /** O operație: la reușită închide foaia și recitește lista, la eșec spune de ce, chiar în foaie dacă e deschisă. */
  const run = async (work, done) => {
    const say = $("#sheet[open] .ad-zi");
    try {
      const res = await work();
      closeSheet();
      if (done) note(typeof done === "function" ? done(res) : done);
      load();
      return res;
    } catch (e) {
      if (say?.isConnected) say.textContent = e.message; else note(e.message);
    }
  };
  /** Foaia unui element. `draw()` dă conținutul, `wire(foaie)` leagă butoanele după deschidere. */
  const sheet = (title, content, wire) => {
    const html = `<header><h2 class="tt">${esc(title)}</h2>${X}</header><div class="curge corpul ad-foaie">${content}<p class="ad-zi" role="alert"></p></div>`;
    openSheet(() => html, title, "foaie");
    wire($("#sheet .ad-foaie"));
  };
  const field = (label, control) => `<label class="ad-camp"><span>${label}</span>${control}</label>`;
  const button = (act, text, cls = "") => `<button type="button" class="ad-b ${cls}" data-do="${act}">${text}</button>`;
  /** Leagă butoanele [data-do] ale foii de funcțiile lor; cât lucrează una, celelalte așteaptă. */
  const wireAll = (box, acts) => box.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-do]");
    if (!b || b.disabled) return;
    const all = [...box.querySelectorAll("[data-do]")];
    all.forEach((x) => { x.disabled = true; });
    await acts[b.dataset.do](b);
    all.forEach((x) => { x.disabled = false; });
  });
  const loadCats = async () => { cats = (await get("categories")).categories; };

  // ---------- foile ----------

  function wordSheet(cat, word) {
    const at = word ? { cat, id: word.id } : { cat };
    sheet(word ? word.name : "Răspuns nou", `<p class="ad-sub">${esc(catName(cat))}${word ? `, sursa: ${SOURCE[word.source] ?? word.source}${word.changed ? ", modificat" : ""}` : ""}</p>
      ${field("Denumire", `<input name="name" maxlength="40" value="${esc(word?.name)}" autocomplete="off">`)}${field("Aliasuri, câte unul pe rând", `<textarea name="aliases" rows="5" autocapitalize="none">${esc(word?.aliases.join("\n"))}</textarea>`)}
      <div class="ad-rb">${button("save", word ? "Salvează" : "Adaugă", "l")}${word ? button("toggle", word.enabled ? "Dezactivează" : "Reactivează") + google(word.name, cat) : ""}</div>`, (box) => {
      const values = () => ({ name: $("[name=name]", box).value, aliases: $("textarea", box).value.split("\n").map((x) => x.trim()).filter(Boolean) });
      wireAll(box, {
        save: () => run(() => post("words", { ...at, ...values(), enabled: word ? Boolean(word.enabled) : true }), "Salvat. E valabil din runda următoare."),
        toggle: () => run(() => post("words", { ...at, enabled: !word.enabled }), word.enabled ? "Răspuns dezactivat." : "Răspuns reactivat."),
      });
    });
  }
  /** Deschide editorul pentru o entitate știută doar după id. */
  const editWord = async (cat, id, name) => {
    const { words } = await get("words", { cat, q: name });
    const word = words.find((w) => w.id === id);
    if (word) wordSheet(cat, word); else note("Răspunsul nu mai e în dicționar.");
  };

  function proposalSheet(p) {
    sheet(p.name, `<p class="ad-sub">${esc(catName(p.cat))}, ${p.voted ? "acceptat prin vot" : "trecut necontestat"}. Scris ${many(p.seen, "o dată", "ori")}, în ${many(p.games, "o partidă", "partide")}.</p>
      <p class="ad-forme">Forme: ${p.forms.map((f) => `<b>${esc(f)}</b>`).join(" ")}</p>
      ${p.status === "nou" ? `${p.alias_of ? `<p class="ad-sub">Jucătorii l-au unit prin vot cu <b>${esc(p.alias_name)}</b>.</p><div class="ad-rb"><button type="button" class="l" data-do="into" data-id="${esc(p.alias_of)}">Alias pentru ${esc(p.alias_name)}</button></div>` : ""}${field("Denumirea corectă", `<input name="name" maxlength="40" value="${esc(p.name)}" autocomplete="off">`)}<div class="ad-rb">${button("ok", "Aprobă", "l")}${button("no", "Respinge")}${google(p.name, p.cat)}</div>
      <h3>Sau e alt nume pentru</h3>${field("Caută în dicționar", '<input type="search" name="into" autocomplete="off" autocapitalize="none">')}<ul class="ad-gasite"></ul>` : `<div class="ad-rb">${google(p.name, p.cat)}</div>`}`, (box) => {
      const item = { cat: p.cat, key: p.key }, found = $(".ad-gasite", box), into = $("[name=into]", box);
      wireAll(box, {
        ok: () => run(() => post("proposals", { act: "aproba", items: [{ ...item, name: $("[name=name]", box).value }] }), "Aprobat. E valabil din runda următoare."),
        no: () => run(() => post("proposals", { act: "respinge", items: [item] }), "Respins."),
        into: (b) => run(() => post("proposals", { act: "aproba", into: b.dataset.id, items: [item] }), "Alias adăugat."),
      });
      let timer;
      into?.addEventListener("input", () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const q = into.value.trim();
          if (q.length < 2) return found.replaceChildren();
          const { words } = await get("words", { cat: p.cat, q }).catch(() => ({ words: [] }));
          if (into.value.trim() === q) found.innerHTML = words.slice(0, 6).map((w) => `<li><button type="button" data-do="into" data-id="${esc(w.id)}">${esc(w.name)}<small>${esc(w.aliases.slice(0, 4).join(", "))}</small></button></li>`).join("") || "<li>Nimic găsit</li>";
        }, 300);
      });
    });
  }

  function reportSheet(r) {
    const item = { cat: r.cat, key: r.key, written: r.written, reporter: r.reporter };
    sheet(r.value, `<p class="ad-sub">${esc(catName(r.cat))}${r.letter ? `, litera ${esc(r.letter)}` : ""}. În dicționar: <b>${esc(r.name)}</b></p><p class="ad-motiv"><b>${esc(REASONS[r.reason] ?? r.reason)}</b>${r.note ? `<br>„${esc(r.note)}”` : ""}<small>${r.guest ? "un invitat" : `@${esc(r.username ?? "cont șters")}`}, ${when(r.created_at)}</small></p>
      <div class="ad-rb">${r.status === "nou" ? button("rezolvat", "Rezolvat", "l") + button("ignorat", "Ignoră") : ""}${button("edit", "Corectează răspunsul")}${r.status === "nou" ? button("off", "Dezactivează răspunsul") : ""}${google(r.name, r.cat)}</div>`, (box) => wireAll(box, {
      rezolvat: () => run(() => post("reports", { act: "rezolvat", item }), "Raportare rezolvată."),
      ignorat: () => run(() => post("reports", { act: "ignorat", item }), "Raportare ignorată."),
      off: () => run(() => post("reports", { act: "dezactiveaza", item }), "Răspuns dezactivat, raportare rezolvată."),
      edit: () => editWord(r.cat, r.key, r.name).catch((e) => note(e.message)),
    }));
  }

  function categorySheet(c) {
    sheet(c ? c.label : "Categorie nouă", `${c ? `<p class="ad-sub">${many(c.words, "un răspuns cunoscut", "răspunsuri cunoscute")}</p>` : ""}
      ${field("Denumire", `<input name="label" maxlength="40" value="${esc(c?.label)}" autocomplete="off">`)}${field("O bucată (în câmpul de scris)", `<input name="one" maxlength="30" value="${esc(c?.one)}" placeholder="Fruct" autocomplete="off">`)}
      ${field("Domeniu", select("domain", "Domeniu", Object.entries(DOMAINS), c?.domain))}${field("Validare", select("kind", "Validare", Object.entries(KIND), c?.kind ?? "extinsa"))}${field("Ilustrație", select("art", "Ilustrație", ARTS.map((a) => [a, a]), c?.art ?? "stea"))}<img class="ad-art" alt="">
      <p class="ad-sub">Închisă și extinsă: necunoscutul ia 0 puncte și poate trece prin vot. Deschisă: necunoscutul trece, dacă nu e contestat.</p>
      <div class="ad-rb">${button("save", c ? "Salvează" : "Adaugă", "l")}${c ? button("toggle", c.active ? "Dezactivează" : "Activează") + button("words", "Vezi răspunsurile") : ""}</div>`, (box) => {
      const art = $("[name=art]", box), show = () => { $(".ad-art", box).src = `/img/obj/${art.value}.webp`; };
      art.addEventListener("change", show);
      show();
      const saved = async (data) => { const res = await post("categories", data); await loadCats(); return res; };
      wireAll(box, {
        save: () => run(() => saved({ id: c?.id, active: c ? Boolean(c.active) : true, ...Object.fromEntries([...box.querySelectorAll("[name]")].map((x) => [x.name, x.value])) }), "Categorie salvată."),
        toggle: () => run(() => saved({ id: c.id, active: !c.active }), c.active ? "Categoria nu mai apare la vot." : "Categoria apare din nou la vot."),
        words: () => { closeSheet(); filters.words = { cat: c.id, q: "", off: "" }; go("words"); },
      });
    });
  }

  function userSheet(u) {
    sheet(u.name, `<p class="ad-sub">@${esc(u.username)}, cont din ${when(u.created_at, { time: false, long: true }).toLowerCase()}</p><div class="fapte"><p><b class="tt">${u.games}</b><span>partide</span></p><p><b class="tt">${u.wins ?? 0}</b><span>victorii</span></p><p><b class="tt">${u.last_at ? when(u.last_at, { time: false }) : "–"}</b><span>ultima partidă</span></p></div>
      ${u.suspended_at ? `<p class="ad-motiv">Suspendat ${when(u.suspended_at)}</p>` : ""}<div class="ad-rb">${button("state", u.suspended_at ? "Reactivează contul" : "Suspendă contul", u.suspended_at ? "l" : "")}${button("pass", "Dă o parolă temporară")}</div><div class="ad-parola"></div>`, (box) => {
      const act = (what) => post(`users/${u.id}`, { act: what });
      wireAll(box, {
        state: () => (u.suspended_at ? run(() => act("reactiveaza"), "Cont reactivat.") : ask(`Suspenzi contul @${u.username}? Iese imediat de pe toate dispozitivele.`, "Suspend", () => run(() => act("suspenda"), "Cont suspendat."))),
        pass: () => ask(`Resetezi parola contului @${u.username}? Cea veche nu mai merge și iese de pe toate dispozitivele.`, "Resetez", async () => {
          try {
            const { password, until } = await act("parola");
            $(".ad-parola", box).innerHTML = `<p>Parola temporară, valabilă până ${when(until).toLowerCase()}. Se vede doar acum:</p><b>${esc(password)}</b>`;
            $(".ad-zi", box).textContent = "";
          } catch (e) { $(".ad-zi", box).textContent = e.message; }
        }),
      });
    });
  }

  // ---------- secțiunile: filtre, cerere, listă ----------

  const row = (i, title, sub, side = "", cls = "") => `<li class="${cls}"><button type="button" class="ad-rand" data-open="${i}"><b>${title}</b><small>${sub}</small></button>${side}</li>`;
  const bars = (rows, name, text) => { const top = Math.max(1, ...rows.map((r) => r.n)); return rows.length ? `<ul class="ad-bare">${rows.map((r) => `<li><span>${esc(name(r))}</span><i style="--v:${(r.n / top) * 100}%"></i><b>${text ? text(r) : r.n}</b></li>`).join("")}</ul>` : '<p class="ad-sub">Încă nimic în perioada asta.</p>'; };
  const valueText = (k, v) => (v == null ? "–" : k === "aliases" ? JSON.parse(v).join(", ") || "–" : k === "domain" ? DOMAINS[v] : k === "kind" ? KIND[v] : ["enabled", "active"].includes(k) ? (v ? "da" : "nu") : String(v));
  const diffs = ({ before, after }) => Object.keys(FIELD).filter((k) => (before ?? {})[k] !== (after ?? {})[k] && ((before && k in before) || (after && k in after))).map((k) => `<small>${FIELD[k]}: ${before ? `${esc(valueText(k, before[k]))} → ` : ""}${after ? esc(valueText(k, after[k])) : "cum era în dicționarul de bază"}</small>`).join("");

  const SECTIONS = {
    proposals: {
      bar: (f) => search(f.q, "Caută o propunere") + catSelect("cat", f.cat, "Toate categoriile") + select("status", "Stare", [["nou", "În așteptare"], ["aprobat", "Aprobate"], ["respins", "Respinse"]], f.status) + select("min", "Frecvență", [["", "1+ partide"], [2, "2+ partide"], [5, "5+ partide"]], f.min) + select("days", "Dată", [["", "Oricând"], [1, "O zi"], [7, "7 zile"], [30, "30 de zile"]], f.days) + select("sort", "Ordine", [["", "Frecvente"], ["noi", "Recente"]], f.sort),
      row: (p, i) => row(i, esc(p.name), `${esc(catName(p.cat))}, ${many(p.seen, "o dată", "ori")} în ${many(p.games, "o partidă", "partide")}, ${when(p.last_at, { time: false }).toLowerCase()}${p.voted ? '<i class="ad-vot">vot</i>' : ""}`,
        p.status === "nou" ? `<button class="ad-ic l" data-quick="aproba" data-i="${i}" aria-label="Aprobă ${esc(p.name)}">${ICON.check}</button><button class="ad-ic" data-quick="respinge" data-i="${i}" aria-label="Respinge ${esc(p.name)}">${ICON.close}</button>` : "", p.status === "nou" ? "bifat" : ""),
      open: proposalSheet, none: "Nicio propunere aici",
    },
    reports: {
      bar: (f) => catSelect("cat", f.cat, "Toate categoriile") + select("status", "Stare", [["nou", "În așteptare"], ["rezolvat", "Rezolvate"], ["ignorat", "Ignorate"]], f.status),
      row: (r, i) => row(i, `${esc(r.value)} → ${esc(r.name)}`, `${esc(REASONS[r.reason] ?? r.reason)}, ${esc(catName(r.cat))}, ${when(r.created_at, { time: false }).toLowerCase()}`),
      open: reportSheet, none: "Nicio raportare aici",
    },
    words: {
      bar: (f) => catSelect("cat", f.cat) + search(f.q, "Caută un răspuns") + select("off", "Stare", [["", "Toate"], ["1", "Doar dezactivate"]], f.off) + '<button type="button" class="ad-nou" data-new>Adaugă</button>',
      top: (res) => `<p class="ad-sub ad-cate">${many(res.total, "un răspuns", "răspunsuri")}</p>`,
      row: (w, i) => row(i, esc(w.name), `${w.aliases.length ? `${esc(w.aliases.slice(0, 5).join(", "))}${w.aliases.length > 5 ? " și altele" : ""}. ` : ""}${SOURCE[w.source] ?? w.source}${w.changed && !["manual", "propunere"].includes(w.source) ? ", modificat" : ""}`, w.enabled ? "" : '<i class="ad-off">oprit</i>', w.enabled ? "" : "stins"),
      open: (w) => wordSheet(filters.words.cat, w), create: () => wordSheet(filters.words.cat, null), none: "Niciun răspuns găsit",
    },
    categories: {
      bar: (f) => select("domain", "Domeniu", [["", "Toate domeniile"], ...Object.entries(DOMAINS)], f.domain) + '<button type="button" class="ad-nou" data-new>Adaugă</button>',
      fetch: async (f) => { await loadCats(); return { list: cats.filter((c) => !f.domain || c.domain === f.domain) }; },
      top: () => `<p class="ad-sub ad-cate">${cats.filter((c) => c.active).length} active din ${cats.length}</p>`,
      row: (c, i) => row(i, esc(c.label), `${DOMAINS[c.domain]}, ${KIND[c.kind].toLowerCase()}, ${many(c.words, "un răspuns", "răspunsuri")}`, `<img class="ad-mic" src="/img/obj/${esc(c.art)}.webp" alt="" loading="lazy">${c.active ? "" : '<i class="ad-off">oprită</i>'}`, c.active ? "" : "stins"),
      open: categorySheet, create: () => categorySheet(null), none: "Nicio categorie",
    },
    users: {
      bar: (f) => search(f.q, "Caută după username sau nume"),
      row: (u, i) => row(i, `${esc(u.name)} <em>@${esc(u.username)}</em>`, `${many(u.games, "o partidă", "partide")}, ${many(u.wins ?? 0, "o victorie", "victorii")}${u.temp_until ? ", parolă temporară" : ""}`, u.suspended_at ? '<i class="ad-off">suspendat</i>' : "", u.suspended_at ? "stins" : ""),
      open: userSheet, none: "Niciun cont găsit",
    },
    stats: {
      bar: (f) => select("days", "Perioada", [["7", "Ultimele 7 zile"], ["30", "Ultimele 30 de zile"], ["90", "Ultimele 90 de zile"]], f.days),
      whole: ({ totals: t, days, active, modes, categories, frequent, unknown }) => {
        const byDay = new Map(active.map((a) => [a.day, a.games])), week = days > 31 ? 7 : 1, span = Array.from({ length: Math.ceil(days / week) }, (_, k) => { let n = 0; for (let j = 0; j < week; j++) n += byDay.get(new Date(Date.now() - (k * week + j) * 864e5).toISOString().slice(0, 10)) ?? 0; return n; }).reverse(), top = Math.max(1, ...span);
        const n = (rows, k) => rows.map((r) => ({ ...r, n: r[k] })), inCat = (r) => `${r.name}, ${catName(r.cat)}`;
        return `<div class="ad-cifre">${[[t.users, "conturi"], [t.games, "partide"], [t.rounds, "runde"], [t.fresh, "conturi noi"], [t.players, "conturi active"], [t.proposals, "propuneri noi", "proposals"], [t.reports, "raportări noi", "reports"]].map(([v, text, to]) => (to ? `<button data-tab="${to}">` : "<p>") + `<b class="tt">${v}</b><span>${text}</span>` + (to ? "</button>" : "</p>")).join("")}</div>
          <h3>Partide pe ${week > 1 ? "săptămână" : "zi"}</h3><div class="grafic" role="img" aria-label="Partide în ultimele ${days} de zile: ${active.reduce((s, a) => s + a.games, 0)}, cel mult ${top} pe ${week > 1 ? "săptămână" : "zi"}">${span.map((v) => `<i class="${v ? "bun" : ""}" style="--v:${v ? Math.max(6, (v / top) * 100) : 3}%" title="${v}"></i>`).join("")}</div><p class="ad-capete"><span>acum ${days} de zile</span><span>cel mult ${top}</span><span>azi</span></p>
          <h3>Jocuri</h3>${bars(n(modes, "games"), (r) => r.name, (r) => many(r.n, "1 partidă", "partide"))}<h3>Categorii de Maraton</h3>${bars(n(categories, "rounds"), (r) => catName(r.cat), (r) => many(r.n, "1 rundă", "runde"))}<h3>Cele mai scrise răspunsuri</h3>${bars(n(frequent, "uses"), inCat)}<h3>Cele mai scrise necunoscute</h3>${bars(n(unknown, "uses"), inCat)}`;
      },
    },
    log: {
      bar: () => "",
      row: (l) => `<li class="ad-log"><p><b>${esc(l.action)}</b><small>${when(l.at)}</small></p><p>${esc(l.what)}</p>${l.changes.length <= 6 ? l.changes.filter((c) => ["words", "categories"].includes(c.t)).map(diffs).join("") : ""}${l.undone_at ? "<small>Anulată</small>" : l.changes.length ? `<button type="button" class="ad-b" data-undo="${l.n}">Anulează</button>` : ""}</li>`,
      none: "Nicio acțiune încă",
    },
  };

  // ---------- încărcarea ----------

  const drawBulk = () => { bulk.hidden = !picked.size; bulk.firstChild.textContent = many(picked.size, "una aleasă", "alese"); };
  async function load(more = false) {
    const section = SECTIONS[tab], mine = ++turn, keep = more ? body.scrollTop : 0;
    if (!more) { picked = new Set(); drawBulk(); }
    try {
      if (!cats) await loadCats();
      if (mine !== turn || !ctx.el.isConnected) return;
      if (!bar.childElementCount && section.bar) bar.innerHTML = section.bar(filters[tab]);
      const res = await (section.fetch ? section.fetch(filters[tab]) : get(tab, { ...filters[tab], from: more ? list.length : "" }));
      if (mine !== turn || !ctx.el.isConnected) return;
      if (section.whole) { body.innerHTML = section.whole(res); return; }
      const got = res.list ?? res.words;
      list = more ? [...list, ...got] : got;
      body.innerHTML = (section.top?.(res) ?? "") + (list.length ? `<ul class="ad-lista">${list.map(section.row).join("")}</ul>${pages(res.more)}` : empty(section.none));
      if (tab === "proposals") body.querySelectorAll("li.bifat").forEach((li, i) => li.insertAdjacentHTML("afterbegin", `<label class="ad-bifa"><input type="checkbox" data-pick="${i}" aria-label="Alege ${esc(list[i].name)}"${picked.has(i) ? " checked" : ""}></label>`));
      body.scrollTop = keep;
    } catch (e) {
      if (mine === turn && ctx.el.isConnected) body.innerHTML = `<div class="incarc" role="alert">${guy3d(6, "worry", { size: "mid" })}<b>${esc(e.message)}</b><button class="cip" data-again>Încearcă din nou</button></div>`;
    }
  }
  function go(to) {
    tab = to;
    ctx.$$(".ad-nav [data-tab]").forEach((b) => { b.setAttribute("aria-selected", b.dataset.tab === tab); if (b.dataset.tab === tab) b.scrollIntoView({ inline: "center", block: "nearest" }); });
    bar.innerHTML = cats ? SECTIONS[tab].bar(filters[tab]) : "";
    body.innerHTML = '<p class="ad-sub ad-cate">Se încarcă</p>';
    load();
  }

  const act = (what, items) => run(() => post("proposals", { act: what, items: items.map(({ cat, key }) => ({ cat, key })) }), ({ done, skipped }) => (skipped.length ? `${done} rezolvate. ${skipped[0]}` : what === "aproba" ? `${many(done, "Un răspuns aprobat", "aprobate")}. Valabil din runda următoare.` : `${many(done, "Una respinsă", "respinse")}.`));
  let typing;
  const filter = () => { Object.assign(filters[tab], Object.fromEntries(new FormData(bar))); load(); };
  ctx.on("click", "[data-tab]", (b) => go(b.dataset.tab));
  ctx.on("change", ".ad-filtre select", filter);
  ctx.on("input", ".ad-filtre input", () => { clearTimeout(typing); typing = ctx.after(350, filter); });
  ctx.on("submit", ".ad-filtre", (_, e) => { e.preventDefault(); clearTimeout(typing); document.activeElement?.blur?.(); filter(); });
  ctx.on("click", "[data-open]", (b) => SECTIONS[tab].open(list[Number(b.dataset.open)]));
  ctx.on("click", "[data-new]", () => SECTIONS[tab].create());
  ctx.on("click", "[data-more]", (b) => { b.disabled = true; load(true); });
  ctx.on("click", "[data-again]", () => load());
  ctx.on("change", "[data-pick]", (b) => { const i = Number(b.dataset.pick); if (b.checked) picked.add(i); else picked.delete(i); drawBulk(); });
  ctx.on("click", "[data-quick]", (b) => { b.disabled = true; act(b.dataset.quick, [list[Number(b.dataset.i)]]); });
  ctx.on("click", "[data-bulk]", (b) => act(b.dataset.bulk, [...picked].map((i) => list[i])));
  ctx.on("click", "[data-undo]", (b) => ask("Anulezi modificarea?", "Anulez", () => run(async () => { await post("undo", { n: Number(b.dataset.undo) }); await loadCats(); }, "Modificarea a fost anulată.")));
  go(tab);
}
