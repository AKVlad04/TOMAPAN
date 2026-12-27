import { CATEGORIES, LETTERS, MAX_ANSWER, MIN_PLAYERS, SETTINGS, countFilled, stopRule } from "./shared/rules.js";
import { connect } from "./net.js";

const $ = (id) => document.getElementById(id);
const label = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.label]));

/** Tot conținutul dinamic trece pe aici: textul nu este interpretat niciodată ca HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

let net = null;
let me = null;
let state = null;
let clockOffset = 0; // ora serverului − ora telefonului
let draft = { seq: 0, answers: {} };
let formSeq = -1;
let finalSentFor = -1;
let saveTimer = null;

const setStatus = (text) => { $("status").textContent = text; };
const serverNow = () => Date.now() + clockOffset;

// ---------- intrare ----------

function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* stocare blocată: jocul merge, dar fără reconectare după refresh */ }
  return value ?? null;
}

function getToken() {
  const existing = store("tomapan_token");
  if (existing) return existing;
  // crypto.randomUUID lipsește pe http:// în rețeaua locală
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
  return store("tomapan_token", token);
}
const token = getToken();

function showHome(message = "") {
  net?.close();
  net = me = state = null;
  draft = { seq: 0, answers: {} };
  formSeq = finalSentFor = -1;
  clearTimeout(saveTimer);
  $("room").hidden = true;
  $("home").hidden = false;
  setStatus(message);
}

function enter(code) {
  const name = $("nameInput").value.trim();
  if (!name) return setStatus("Introdu un nume.");
  store("tomapan_name", name);
  setStatus("Mă conectez…");
  history.replaceState({}, "", `?room=${code}`);
  net?.close();
  net = connect({
    code, token, name,
    onMessage,
    onOnline: (ok) => setStatus(ok ? "" : "Conexiune pierdută. Mă reconectez…"),
    onClosed: (reason) => {
      store("tomapan_room", "");
      showHome(reason || "Conexiunea s-a închis.");
    },
  });
}

$("homeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const code = $("codeInput").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return setStatus("Introdu codul de 6 caractere al camerei.");
  enter(code);
});

$("createBtn").addEventListener("click", async () => {
  if (!$("homeForm").nameInput.reportValidity()) return;
  $("createBtn").disabled = true;
  try {
    const res = await fetch("/api/rooms", { method: "POST" });
    if (!res.ok) throw new Error();
    enter((await res.json()).code);
  } catch {
    setStatus("Nu am putut crea camera. Verifică internetul și încearcă din nou.");
  } finally {
    $("createBtn").disabled = false;
  }
});

$("leaveBtn").addEventListener("click", () => {
  if (!confirm("Ieși din cameră?")) return;
  net.send({ t: "leave" });
  store("tomapan_room", "");
  history.replaceState({}, "", location.pathname);
  $("codeInput").value = "";
  showHome();
});

// ---------- mesaje ----------

function onMessage(msg) {
  if (msg.t === "error") return setStatus(msg.message);
  if (msg.t === "welcome") {
    me = msg.id;
    finalSentFor = -1;
    // Aceeași rundă: ce e pe ecran e mai nou decât ce a apucat să ajungă la server.
    if (draft.seq === msg.seq) sendAnswers();
    else draft = { seq: msg.seq, answers: msg.answers };
    return;
  }
  if (msg.t !== "state") return;
  if (state && state.phase !== msg.phase) setStatus("");
  state = msg;
  clockOffset = msg.now - Date.now();
  if (draft.seq !== msg.seq) draft = { seq: msg.seq, answers: {} };
  store("tomapan_room", msg.code);
  render();
}

function sendAnswers(extra) {
  clearTimeout(saveTimer);
  saveTimer = null;
  return net?.send({ t: "answers", seq: draft.seq, answers: draft.answers, ...extra });
}

const send = (t, extra) => {
  if (!net.send({ t, seq: state.seq, ...extra })) setStatus("Nu ești conectat. Încearcă din nou imediat.");
};

// ---------- afișare ----------

const self = () => state.players.find((p) => p.id === me);
const isHost = () => state.host === me;
const isPlaying = () => state.phase === "playing" || state.phase === "grace";

function render() {
  const { phase } = state;
  $("home").hidden = true;
  $("room").hidden = false;
  $("roomCode").textContent = state.code;
  $("roundLabel").textContent = state.round
    ? `Runda ${state.round}${state.settings.rounds ? ` din ${state.settings.rounds}` : ""}` : "";

  $("lobby").hidden = phase !== "lobby";
  $("starting").hidden = phase !== "starting";
  $("play").hidden = !(isPlaying() || phase === "collecting");
  $("results").hidden = !(phase === "results" || phase === "finished");

  if (phase === "lobby") renderLobby();
  if (!$("play").hidden) renderPlay();
  if (!$("results").hidden) renderResults();
  renderPlayers();
  tickClock();
}

const optionText = {
  rounds: (v) => (v ? `${v} runde` : "Nelimitat"),
  seconds: (v) => (v ? `${v} secunde` : "Nelimitat"),
  grace: (v) => (v ? `${v} secunde` : "Fără"),
  difficulty: (v) => (v === "normal" ? "Normal" : "Dificil"),
};
const settingLabel = { rounds: "Runde", seconds: "Timp", grace: "Grație după STOP", difficulty: "Dificultate" };
const selects = {};
for (const [key, { options }] of Object.entries(SETTINGS)) {
  selects[key] = el("select", {}, ...options.map((v) => el("option", { value: v, textContent: optionText[key](v) })));
  selects[key].addEventListener("change", () => {
    send("settings", { settings: { [key]: options[selects[key].selectedIndex] } });
  });
  $("settings").append(el("label", {}, settingLabel[key], selects[key]));
}

function renderLobby() {
  const link = `${location.origin}/?room=${state.code}`;
  if ($("linkField").value !== link) {
    $("linkField").value = link;
    $("qr").src = `/api/rooms/${state.code}/qr.svg`;
  }
  for (const [key, select] of Object.entries(selects)) {
    select.value = state.settings[key];
    select.disabled = !isHost();
  }
  const enough = state.players.filter((p) => p.online).length >= MIN_PLAYERS;
  $("startBtn").disabled = !isHost() || !enough;
  $("startBtn").textContent = !enough ? "Aștept cel puțin 2 jucători" : isHost() ? "Start" : `Așteaptă să pornească ${hostName()}`;
}

const hostName = () => state.players.find((p) => p.id === state.host)?.name ?? "gazda";

function renderPlay() {
  $("letter").textContent = state.letter;
  if (formSeq !== state.seq) buildForm();
  const player = self();
  const editable = isPlaying() && player?.inRound && !player.locked;
  for (const input of $("answers").querySelectorAll("input")) input.disabled = !editable;
  if (state.phase === "collecting" && player?.inRound && finalSentFor !== state.seq) {
    if (sendAnswers({ final: true })) finalSentFor = state.seq;
  }
}

function buildForm() {
  formSeq = state.seq;
  $("answers").replaceChildren(...state.categories.map((cat) => {
    const input = el("input", {
      name: cat, value: draft.answers[cat] || "", maxLength: MAX_ANSWER,
      autocomplete: "off", autocapitalize: "words", spellcheck: false, enterKeyHint: "next",
    });
    input.setAttribute("autocorrect", "off");
    input.addEventListener("input", () => {
      draft.answers[cat] = input.value;
      saveTimer ??= setTimeout(sendAnswers, 400);
      tickClock();
    });
    return el("label", {}, label[cat] ?? cat, input);
  }));
  if (self()?.inRound) $("answers").querySelector("input").focus();
}

$("answers").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const inputs = [...$("answers").querySelectorAll("input")];
  inputs[inputs.indexOf(e.target) + 1]?.focus();
});
$("answers").addEventListener("submit", (e) => e.preventDefault());
document.addEventListener("visibilitychange", () => { if (document.hidden && saveTimer) sendAnswers(); });

function renderPlayers() {
  const inPlay = isPlaying() || state.phase === "collecting";
  $("playersCard").hidden = inPlay;
  $(inPlay ? "progress" : "players").replaceChildren(...state.players.map((p) => {
    const info = !p.online ? "deconectat"
      : !inPlay ? `${p.score} p`
      : !p.inRound ? "așteaptă"
      : p.locked ? "STOP ✓" : `${p.filled}/${state.categories.length}`;
    return el("li", { className: p.online ? "" : "off" },
      el("span", { textContent: `${p.name}${p.id === me ? " (tu)" : ""}${p.id === state.host ? " · gazdă" : ""}` }),
      el("strong", { textContent: info }));
  }));
}

function renderResults() {
  const { results, standings } = state;
  const finished = state.phase === "finished";
  const winners = standings.filter((s) => s.rank === 1).map((s) => s.name);
  $("resultsTitle").textContent = !finished ? "Clasament"
    : winners.length > 1 ? `Egalitate: ${winners.join(", ")}` : `Câștigător: ${winners[0] ?? "—"}`;

  const button = (text, t, className = "") => el("button", { type: "button", textContent: text, className, onclick: () => send(t) });
  $("resultActions").replaceChildren(...(!isHost()
    ? [el("p", { textContent: `Așteaptă ca ${hostName()} să continue.` })]
    : finished ? [button("Revanșă", "rematch", "primary")]
    : [button("Runda următoare", "start", "primary"), button("Încheie partida", "end")]));

  $("standings").replaceChildren(...standings.map((s) => el("li", {},
    el("span", { textContent: `${s.rank}. ${s.name}` }), el("strong", { textContent: `${s.score} p` }))));

  $("roundTitle").textContent = `Litera ${results.letter}${results.stoppedBy ? ` · STOP: ${results.stoppedBy}` : ""}`;
  $("cells").replaceChildren(...state.categories.map((cat) => el("section", { className: "cell" },
    el("h4", { textContent: label[cat] ?? cat }),
    ...results.players.map((p) => {
      const { value, points } = results.cells[cat][p.id];
      return el("div", { className: "answer" },
        el("span", { className: "who", textContent: p.name }),
        el("span", { className: value && !points ? "wrong" : "", textContent: value || "—" }),
        el("strong", { textContent: points }));
    }))),
  el("section", { className: "cell" }, el("h4", { textContent: "Total rundă" }),
    ...results.players.map((p) => el("div", { className: "answer" },
      el("span", { className: "who", textContent: p.name }), el("span"), el("strong", { textContent: p.total })))));
}

// ---------- ceas și STOP ----------

function currentRule() {
  return stopRule(serverNow() - state.startedAt, state.settings.seconds, state.categories.length);
}

function tickClock() {
  if (!state) return;
  if (state.phase === "starting") {
    const letters = LETTERS[state.settings.difficulty];
    $("spinner").textContent = letters[Math.floor(Math.random() * letters.length)];
  }
  if ($("play").hidden) return;

  const left = state.deadline ? Math.max(0, Math.ceil((state.deadline - serverNow()) / 1000)) : null;
  $("timer").textContent = state.phase === "collecting" ? "…" : left ?? "∞";
  $("timer").classList.toggle("urgent", left != null && left <= 10);

  const player = self();
  const filled = countFilled(draft.answers);
  let info;
  let canStop = false;
  if (state.phase === "collecting") info = "Se adună răspunsurile…";
  else if (!player?.inRound) info = "Runda e în curs. Intri la următoarea.";
  else if (player.locked) info = "Ai apăsat STOP. Răspunsurile tale sunt blocate.";
  else if (state.phase === "grace") {
    const who = state.players.find((p) => p.id === state.stoppedBy)?.name ?? "Cineva";
    info = `${who} a apăsat STOP! Termină repede.`;
  } else {
    const { need, next } = currentRule();
    canStop = filled >= need;
    info = canStop ? `Poți apăsa STOP (${filled}/${state.categories.length}).` : `STOP de la ${need} răspunsuri (ai ${filled}).`;
    if (!canStop && next) info += ` În ${Math.ceil(next.inMs / 1000)}s ajung ${next.need}.`;
  }
  $("stopInfo").textContent = info;
  $("stopBtn").disabled = !canStop;
}
setInterval(tickClock, 100);

$("stopBtn").addEventListener("click", () => {
  clearTimeout(saveTimer);
  saveTimer = null;
  send("stop", { answers: draft.answers });
});

$("startBtn").addEventListener("click", () => send("start"));

$("shareBtn").addEventListener("click", async () => {
  const url = $("linkField").value;
  try {
    // share și clipboard există doar pe https:// sau localhost
    if (navigator.share) await navigator.share({ title: "TOMAPAN", url });
    else {
      await navigator.clipboard.writeText(url);
      setStatus("Link copiat.");
    }
  } catch (e) {
    if (e.name === "AbortError") return;
    $("linkField").select();
    setStatus("Copiază link-ul selectat.");
  }
});

// ---------- pornire ----------

$("nameInput").value = store("tomapan_name") || "";
const urlCode = (new URLSearchParams(location.search).get("room") || "").toUpperCase();
$("codeInput").value = urlCode;
showHome(urlCode ? "Scrie-ți numele și intră în cameră." : "");
// După refresh revenim direct în camera în care eram; un link nou cere confirmarea numelui.
if (urlCode && urlCode === store("tomapan_room") && $("nameInput").value) enter(urlCode);
