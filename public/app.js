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
  $("results").hidden = $("roundCard").hidden = !(phase === "results" || phase === "finished");
  if (phase !== "results") $("votePanel").hidden = true;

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
      : !inPlay ? (state.phase === "results" ? (p.ready ? "gata ✓" : "verifică…") : `${p.score} p`)
      : !p.inRound ? "așteaptă"
      : p.locked ? "STOP ✓" : `${p.filled}/${state.categories.length}`;
    return el("li", { className: p.online ? "" : "off" },
      el("span", { textContent: `${p.name}${p.id === me ? " (tu)" : ""}${p.id === state.host ? " · gazdă" : ""}` }),
      el("strong", { textContent: info }));
  }));
}

const participates = () => state.results.players.some((p) => p.id === me);
const isLastRound = () => state.settings.rounds > 0 && state.round >= state.settings.rounds;
const sameAs = ({ cat, id }) => Object.entries(state.results.cells[cat]).filter(([, c]) => c.id === id);
const nameOf = (id) => state.results.players.find((p) => p.id === id)?.name ?? "—";

function renderResults() {
  const { results, standings, vote } = state;
  const finished = state.phase === "finished";
  const winners = standings.filter((s) => s.rank === 1).map((s) => s.name);
  $("resultsTitle").textContent = !finished ? "Clasament provizoriu"
    : winners.length > 1 ? `Egalitate: ${winners.join(", ")}` : `Câștigător: ${winners[0] ?? "—"}`;
  $("standings").replaceChildren(...standings.map((s) => {
    const round = results.players.find((p) => p.id === s.id)?.total;
    const medal = finished ? ["🥇 ", "🥈 ", "🥉 "][s.rank - 1] ?? "" : "";
    return el("li", {},
      el("span", { textContent: `${medal}${s.rank}. ${s.name}${s.id === me ? " (tu)" : ""}` }),
      el("strong", { textContent: `${finished || round == null ? "" : `+${round} · `}${s.score} p` }));
  }));

  renderNext(finished);
  renderVote(vote);
  renderCells();
}

function renderNext(finished) {
  $("next").hidden = finished;
  $("rematchBtn").hidden = !finished || !isHost();
  if (finished) return;
  const pending = Boolean(state.vote);
  const enough = isLastRound() || state.players.filter((p) => p.online).length >= MIN_PLAYERS;
  const ready = state.players.filter((p) => p.ready).length;
  $("readyInfo").textContent = pending ? "Se continuă după încheierea contestațiilor."
    : !enough ? "Aștept cel puțin 2 jucători conectați."
    : `Pregătiți: ${ready} din ${state.players.length}`;
  $("readyBtn").disabled = pending || self()?.ready;
  $("readyBtn").textContent = self()?.ready ? "Gata ✓" : "Gata";
  $("hostButtons").hidden = !isHost();
  $("nextBtn").textContent = isLastRound() ? "Arată podiumul" : "Pornește acum";
  $("nextBtn").disabled = pending || !enough;
  $("endBtn").hidden = isLastRound();
  $("endBtn").disabled = pending;
}

function renderVote(vote) {
  $("votePanel").hidden = !vote;
  if (!vote) return;
  const contest = state.contests[vote.n];
  const same = sameAs(contest);
  const [, first] = same[0];
  const fixed = first.status === "corrected";
  const waiting = state.contests.length - vote.n - 1;
  $("voteTitle").textContent = `Vot · ${label[contest.cat]} · litera ${state.results.letter}${waiting ? ` · încă ${waiting} în așteptare` : ""}`;
  $("voteAnswer").textContent = fixed ? `${first.value.trim()} → ${first.name}` : first.value.trim();
  $("voteInfo").textContent = `Răspuns dat de ${same.map(([id]) => nameOf(id)).join(", ")}. Acum: ${first.points ? "acceptat" : "neacceptat"}.`;
  $("voteSearch").href = `https://www.google.com/search?q=${encodeURIComponent(`${fixed ? first.name : first.value.trim()} ${label[contest.cat]}`)}`;

  const eligible = vote.voters.includes(me);
  $("voteButtons").hidden = !eligible || state.voted;
  $("voteState").textContent = `${state.voted ? "Ai votat. " : eligible ? ""
    : participates() ? "E răspunsul tău, deci votează ceilalți. " : "Votează doar participanții rundei. "}Voturi: ${vote.cast} din ${vote.voters.length}`;
}

function verdictOf(cell) {
  if (cell.voted != null) return cell.voted ? ["ok", "Acceptat prin vot"] : ["bad", "Respins prin vot"];
  const alias = cell.name && cell.name.toLowerCase() !== cell.value.trim().toLowerCase();
  return {
    valid: ["ok", alias ? `Corect: ${cell.name}` : "Corect"],
    corrected: ["fixed", `Corectat automat: ${cell.name}`],
    unknown: ["unknown", "Necunoscut în dicționar"],
    invalid: ["bad", `Invalid pentru litera ${state.results.letter}`],
    empty: ["", "Fără răspuns"],
  }[cell.status];
}

const reason = { 20: "singurul corect", 10: "diferit de ceilalți", 5: "la fel cu altcineva" };
const badge = (points) => el("b", { className: `pts p${points}`, textContent: points });

function answerText(cell, who = "") {
  const [kind, text] = verdictOf(cell);
  return el("span", {}, who, cell.value.trim() || "—",
    el("span", { className: `verdict ${kind}`, textContent: text + (cell.points ? ` · ${reason[cell.points]}` : "") }));
}

function contestInfo(cat, cell) {
  if (cell.status === "empty") return [];
  const n = state.contests.findIndex((c) => c.cat === cat && c.id === cell.id);
  if (n < 0) {
    if (state.phase !== "results" || !participates()) return [];
    return [el("button", { type: "button", textContent: "Contestă", onclick: () => send("contest", { cat, id: cell.id }) })];
  }
  const { result } = state.contests[n];
  const text = !result ? (state.vote?.n === n ? "Se votează acum" : "Așteaptă la rând pentru vot")
    : `Vot: ${result.yes} acceptă · ${result.no} respinge${result.yes === result.no ? " · verdictul a rămas" : ""}`;
  return [el("span", { className: "verdict", textContent: text })];
}

const openCats = new Set();
let cellsKey = "";

/** Se reface doar când s-a schimbat ceva: altfel un mesaj sosit în timpul atingerii ar înghiți apăsarea. */
function renderCells() {
  const { results, contests, vote } = state;
  const key = JSON.stringify([state.seq, state.phase, me, results, contests, vote?.n]);
  if (key === cellsKey) return;
  if (JSON.parse(cellsKey || "[]")[0] !== state.seq) openCats.clear();
  cellsKey = key;

  const own = results.players.find((p) => p.id === me);
  $("roundTitle").textContent = `Litera ${results.letter}${results.stoppedBy ? ` · STOP: ${results.stoppedBy}` : ""}`;
  $("roundHint").textContent = `${own ? "Răspunsurile tale." : "Nu ai jucat runda aceasta."} Apasă o categorie ca să vezi ce au scris toți.`;
  const focused = document.activeElement?.closest?.(".cat")?.dataset.cat;

  $("cells").replaceChildren(...state.categories.map((cat) => {
    const row = results.cells[cat];
    const flagged = contests.some((c) => c.cat === cat && !c.result);
    const title = el("span", { className: "catName" }, label[cat], ...(flagged ? [el("span", { className: "flag", textContent: " · la vot" })] : []));
    const summary = el("summary", {}, title, own ? badge(row[me].points) : "", ...(own ? [answerText(row[me])] : []));
    const details = el("details", { className: "cat", open: openCats.has(cat) }, summary,
      ...results.players.map((p) => el("div", { className: `answer${p.id === me ? " me" : ""}` },
        answerText(row[p.id], el("span", { className: "muted", textContent: `${p.name}: ` })),
        badge(row[p.id].points),
        ...contestInfo(cat, row[p.id]))));
    details.dataset.cat = cat;
    details.addEventListener("toggle", () => openCats[details.open ? "add" : "delete"](cat));
    return details;
  }), ...(own ? [el("p", { className: "total" }, "Total rundă", el("span", { textContent: `${own.total} p` }))] : []));
  if (focused) $("cells").querySelector(`[data-cat="${focused}"] summary`)?.focus({ preventScroll: true });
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
  const left = state.deadline ? Math.max(0, Math.ceil((state.deadline - serverNow()) / 1000)) : null;
  if (state.vote) {
    $("voteTimer").textContent = left;
    $("voteTimer").classList.toggle("urgent", left <= 5);
  }
  if ($("play").hidden) return;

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
$("nextBtn").addEventListener("click", () => send("start"));
$("endBtn").addEventListener("click", () => send("end"));
$("rematchBtn").addEventListener("click", () => send("rematch"));
$("readyBtn").addEventListener("click", () => send("ready"));
$("voteYes").addEventListener("click", () => send("vote", { n: state.vote?.n, accept: true }));
$("voteNo").addEventListener("click", () => send("vote", { n: state.vote?.n, accept: false }));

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
