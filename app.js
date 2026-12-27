import { firebaseConfig } from "./firebase-config.js";

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
  getFirestore,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const els = {
  setupPanel: document.getElementById("setupPanel"),
  gamePanel: document.getElementById("gamePanel"),
  playerNameInput: document.getElementById("playerNameInput"),
  maxPlayersSelect: document.getElementById("maxPlayersSelect"),
  createRoomBtn: document.getElementById("createRoomBtn"),
  joinRoomBtn: document.getElementById("joinRoomBtn"),
  roomIdInput: document.getElementById("roomIdInput"),
  roomIdLabel: document.getElementById("roomIdLabel"),
  mySymbolLabel: document.getElementById("mySymbolLabel"),
  letterLabel: document.getElementById("letterLabel"),
  phaseLabel: document.getElementById("phaseLabel"),
  playersLabel: document.getElementById("playersLabel"),
  setupStatusText: document.getElementById("setupStatusText"),
  statusText: document.getElementById("statusText"),
  copyLinkBtn: document.getElementById("copyLinkBtn"),
  resetBtn: document.getElementById("resetBtn"),
  leaveBtn: document.getElementById("leaveBtn"),
  spectatorNote: document.getElementById("spectatorNote"),
  waitingPanel: document.getElementById("waitingPanel"),
  waitingSub: document.getElementById("waitingSub"),
  startBtn: document.getElementById("startBtn"),
  letterOverlay: document.getElementById("letterOverlay"),
  matrixLetter: document.getElementById("matrixLetter"),
  answersForm: document.getElementById("answersForm"),
  finishBtn: document.getElementById("finishBtn"),
  resultsPanel: document.getElementById("resultsPanel"),
  resultsMeta: document.getElementById("resultsMeta"),
  resultsTable: document.getElementById("resultsTable"),
};

const state = {
  uid: getOrCreateUid(),
  playerName: "",
  roomId: null,
  myRole: null, // 'P1'..'P5' | 'S'
  unsubRoom: null,
  room: null,
  answerDb: null,
  answerSets: null,
  localDraft: createEmptyAnswers(),
  saveTimers: {},
  lastRoundSeen: null,
  lastStartKey: "",
  startAdvanceTimer: null,
};

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 5;

boot().catch(showError);

async function boot() {
  setStatus("Încarc baza de răspunsuri...");
  const { answerDb, answerSets } = await loadAnswerDb();
  state.answerDb = answerDb;
  state.answerSets = answerSets;

  hydratePlayerName();

  wireUI();
  wireFormAutosave();

  const roomFromUrl = getRoomIdFromUrl();
  if (roomFromUrl) {
    els.roomIdInput.value = roomFromUrl;
    await joinRoom(roomFromUrl);
  } else {
    setStatus("Pregătit.");
  }
}

function wireUI() {
  els.createRoomBtn.addEventListener("click", async () => {
    try {
      requirePlayerName();
      const maxPlayers = clampPlayersCount(Number(els.maxPlayersSelect?.value || MIN_PLAYERS));
      const roomId = await createRoom(maxPlayers);
      await joinRoom(roomId);
    } catch (e) {
      showError(e);
    }
  });

  els.joinRoomBtn.addEventListener("click", async () => {
    try {
      requirePlayerName();
      const roomId = normalizeRoomId(els.roomIdInput.value);
      if (!roomId) return setStatus("Introdu un cod de cameră.");
      await joinRoom(roomId);
    } catch (e) {
      showError(e);
    }
  });

  els.copyLinkBtn.addEventListener("click", async () => {
    if (!state.roomId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("room", state.roomId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setStatus("Link copiat.");
    } catch {
      setStatus("Nu pot copia automat. Copiază manual link-ul din adresă.");
    }
  });

  els.resetBtn.addEventListener("click", async () => {
    if (!state.roomId) return;
    if (state.myRole !== "P1") {
      return setStatus("Doar Jucătorul 1 poate da reset.");
    }
    try {
      await resetRoom(state.roomId);
    } catch (e) {
      showError(e);
    }
  });

  els.startBtn.addEventListener("click", async () => {
    if (!state.roomId) return;
    if (state.myRole !== "P1") return setStatus("Doar Jucătorul 1 poate da Start.");
    try {
      await startRound(state.roomId);
    } catch (e) {
      showError(e);
    }
  });

  els.finishBtn.addEventListener("click", async () => {
    if (!state.roomId) return;
    if (state.myRole === "S") return;

    try {
      await finishRound(state.roomId);
    } catch (e) {
      showError(e);
    }
  });

  els.leaveBtn.addEventListener("click", () => {
    leaveRoom().catch(showError);
  });

  window.addEventListener("beforeunload", () => {
    if (state.unsubRoom) state.unsubRoom();
  });
}

function initBoardUI() {
  // kept for backwards compatibility; no-op in TOMAPAN
}

async function createRoom(maxPlayers) {
  const roomId = generateRoomId();
  const ref = doc(db, "rooms", roomId);
  const letter = randomGameLetter();
  const categories = getCategories();
  const mp = clampPlayersCount(maxPlayers);
  const roleKeys = getRoleKeys(mp);
  const players = Object.fromEntries(roleKeys.map((r) => [r, ""]));
  players.P1 = state.uid;

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) throw new Error("Coliziune cod cameră. Reîncearcă.");

    tx.set(ref, {
      createdAt: serverTimestamp(),
      status: "lobby",
      round: 1,
      maxPlayers: mp,
      letter,
      categories,
      players,
      names: {
        [state.uid]: state.playerName,
      },
      matchTotals: {
        [state.uid]: 0,
      },
      drafts: {},
      left: {},
      startedAt: null,
      startedAtMs: null,
      finishedAt: null,
      finishedBy: "",
      final: null,
      lastUpdateAt: serverTimestamp(),
    });
  });

  return roomId;
}

async function joinRoom(roomIdRaw) {
  const roomId = normalizeRoomId(roomIdRaw);
  if (!roomId) throw new Error("Cod cameră invalid.");

  const ref = doc(db, "rooms", roomId);

  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error("Camera nu există.");
    }

    const room = snap.data();
    const maxPlayers = clampPlayersCount(room.maxPlayers ?? MIN_PLAYERS);
    const roleKeys = getRoleKeys(maxPlayers);
    const players = ensurePlayersShape(room.players || {}, maxPlayers);
    const names = room.names || {};
    const left = room.left || {};
    const matchTotals = room.matchTotals || {};

    let myRole = "S";

    // Reconnect to the same slot if already present.
    for (const role of roleKeys) {
      if (players[role] === state.uid) {
        myRole = role;
        break;
      }
    }

    // Otherwise, claim the first free slot.
    if (myRole === "S") {
      for (const role of roleKeys) {
        if (!players[role]) {
          players[role] = state.uid;
          myRole = role;
          tx.update(ref, { players });
          break;
        }
      }
    }

    // Always refresh my display name and mark me as not-left.
    names[state.uid] = state.playerName;
    left[state.uid] = false;
    if (matchTotals[state.uid] == null) matchTotals[state.uid] = 0;
    tx.update(ref, { names, left, matchTotals });

    return { myRole };
  });

  state.roomId = roomId;
  state.myRole = result.myRole;
  state.lastRoundSeen = null;
  state.lastStartKey = "";
  if (state.startAdvanceTimer) {
    clearTimeout(state.startAdvanceTimer);
    state.startAdvanceTimer = null;
  }

  showGamePanel();
  // Safety: never show form/overlay right when entering.
  els.answersForm?.classList.add("hidden");
  els.letterOverlay?.classList.add("hidden");
  els.roomIdLabel.textContent = roomId;
  els.mySymbolLabel.textContent = "—";
  els.spectatorNote.style.display = state.myRole === "S" ? "block" : "none";

  const url = new URL(window.location.href);
  url.searchParams.set("room", roomId);
  window.history.replaceState({}, "", url);

  if (state.unsubRoom) state.unsubRoom();
  state.unsubRoom = onSnapshot(ref, (snap) => {
    if (!snap.exists()) {
      setStatus("Camera a fost ștearsă.");
      return;
    }
    state.room = snap.data();
    renderRoom();
  });

  setStatus("Conectat.");
}

function renderRoom() {
  const room = state.room;
  if (!room) return;

  const maxPlayers = clampPlayersCount(room.maxPlayers ?? MIN_PLAYERS);
  const roleKeys = getRoleKeys(maxPlayers);
  const players = ensurePlayersShape(room.players || {}, maxPlayers);
  const names = room.names || {};
  const round = Number.isFinite(room.round) ? room.round : 1;
  const connectedUids = roleKeys.map((r) => players[r]).filter(Boolean);
  const connectedCount = connectedUids.length;
  const enoughPlayers = connectedCount >= maxPlayers;
  const status = room.status || "lobby";

  if (state.lastRoundSeen === null) state.lastRoundSeen = round;
  if (round !== state.lastRoundSeen) {
    state.lastRoundSeen = round;
    clearLocalAnswers();
    state.lastStartKey = "";
    els.letterOverlay?.classList.add("hidden");
    if (state.startAdvanceTimer) {
      clearTimeout(state.startAdvanceTimer);
      state.startAdvanceTimer = null;
    }
  }

  const isFinished = status === "finished";
  const isPlaying = status === "playing";
  const isStarting = status === "starting";

  // Hard rule: overlay is ONLY visible while the room is starting.
  if (!isStarting) {
    els.letterOverlay?.classList.add("hidden");
  }

  els.letterLabel.textContent = isPlaying || isFinished ? room.letter || "-" : "-";
  els.phaseLabel.textContent =
    isFinished
      ? "Terminat"
      : isPlaying
        ? "În joc"
        : isStarting
          ? "Pornim"
          : enoughPlayers
            ? "Pregătit"
            : `Aștept (${connectedCount}/${maxPlayers})`;

  const playerNames = roleKeys.map((role, idx) => {
    const uid = players[role];
    if (!uid) return "—";
    return names[uid] || `Jucător ${idx + 1}`;
  });
  els.mySymbolLabel.textContent = playerNames.join(" / ");

  // Second row shows cumulative score (punctaj parcurs)
  const matchTotals = room.matchTotals || {};
  const matchParts = roleKeys.map((role) => {
    const uid = players[role];
    return uid ? (matchTotals[uid] ?? 0) : 0;
  });
  els.playersLabel.textContent = matchParts.join(" • ");

  // UX rules:
  // - Don't show inputs until BOTH connected AND creator pressed Start (status=playing)
  // - After Finish, hide inputs and only show results
  const showForm = enoughPlayers && isPlaying && !isFinished;
  els.answersForm.classList.toggle("hidden", !showForm);

  const canEdit = showForm && state.myRole !== "S";
  setFormEnabled(canEdit);

  // Waiting panel visibility
  const showWaiting = !isFinished && (!enoughPlayers || !isPlaying);
  els.waitingPanel.classList.toggle("hidden", !showWaiting);

  // Start button only when both connected, not started, and I'm P1
  const canStart = enoughPlayers && !isPlaying && !isStarting && !isFinished && state.myRole === "P1";
  els.startBtn.classList.toggle("hidden", !canStart);

  if (showWaiting) {
    if (!enoughPlayers) {
      els.waitingSub.textContent = `Aștept ${maxPlayers} jucători (${connectedCount}/${maxPlayers}). Trimite link-ul. Câmpurile apar după Start.`;
    } else if (isStarting) {
      els.waitingSub.textContent = "Pornim runda...";
    } else {
      els.waitingSub.textContent = "Toți jucătorii sunt conectați. Jucătorul 1 apasă Start.";
    }
  }

  // Pull my latest draft from room (so reloads keep text) only during playing.
  if (showForm) {
    const drafts = room.drafts || {};
    const myDraft = drafts[state.uid] || {};
    syncFormFromDraft(myDraft);
  }

  // Matrix start animation
  if (enoughPlayers && isStarting && !isFinished) {
    const startKey = String(room.startedAtMs || room.startedAt?.seconds || room.startedAt || "") + ":" + String(round);
    if (startKey && state.lastStartKey !== startKey) {
      state.lastStartKey = startKey;
      playMatrixLetter(room.letter || "A");
      scheduleAdvanceToPlaying(room);
    }
    // If starting has been going on for a while, advance to playing (any client can do this).
    maybeAdvanceToPlaying(room).catch(() => {});
  }

  if (!enoughPlayers) {
    setStatus(`Aștept jucători (${connectedCount}/${maxPlayers})... Trimite link-ul.`);
  } else if (isFinished) {
    setStatus("Runda s-a terminat.");
  } else if (isPlaying) {
    setStatus("Runda a început. Scrie răspunsurile.");
  } else {
    setStatus("Așteaptă Start de la Jucătorul 1.");
  }

  renderResultsIfFinished(room);
}

async function startRound(roomId) {
  const ref = doc(db, "rooms", roomId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Camera nu există.");
    const room = snap.data();
    const maxPlayers = clampPlayersCount(room.maxPlayers ?? MIN_PLAYERS);
    const roleKeys = getRoleKeys(maxPlayers);
    const players = ensurePlayersShape(room.players || {}, maxPlayers);
    const connectedCount = roleKeys.map((r) => players[r]).filter(Boolean).length;
    const enoughPlayers = connectedCount >= maxPlayers;
    if (!enoughPlayers) throw new Error(`Așteaptă să intre toți jucătorii (${connectedCount}/${maxPlayers}).`);
    if (players.P1 !== state.uid) throw new Error("Doar Jucătorul 1 poate da Start.");

    const status = room.status || "lobby";
    if (status === "playing" || status === "finished") return;

    tx.update(ref, {
      status: "starting",
      startedAt: serverTimestamp(),
      startedAtMs: Date.now(),
      lastUpdateAt: serverTimestamp(),
    });
  });
}

function scheduleAdvanceToPlaying(room) {
  // Ensure we get a second chance to advance, even if no new snapshots arrive.
  if (state.startAdvanceTimer) {
    clearTimeout(state.startAdvanceTimer);
    state.startAdvanceTimer = null;
  }

  const durMs = 2200;
  const startedMs = Number(room.startedAtMs);
  const nowMs = Date.now();
  const waitMs = Number.isFinite(startedMs) && startedMs > 0 ? Math.max(0, durMs - (nowMs - startedMs)) : durMs;

  state.startAdvanceTimer = setTimeout(() => {
    maybeAdvanceToPlaying(state.room || room).catch(() => {});
  }, waitMs + 80);
}

async function maybeAdvanceToPlaying(room) {
  if (!state.roomId) return;
  if ((room.status || "") !== "starting") return;

  let startedMs = Number(room.startedAtMs);
  if (!Number.isFinite(startedMs) || startedMs <= 0) {
    if (!room.startedAt || typeof room.startedAt.toDate !== "function") return;
    startedMs = room.startedAt.toDate().getTime();
  }

  const nowMs = Date.now();
  // duration of overlay effect
  const durMs = 2200;
  if (nowMs - startedMs < durMs) return;

  const ref = doc(db, "rooms", state.roomId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const cur = snap.data();
    if ((cur.status || "") !== "starting") return;
    tx.update(ref, {
      status: "playing",
      lastUpdateAt: serverTimestamp(),
    });
  });
}

function playMatrixLetter(finalLetter) {
  const overlay = els.letterOverlay;
  const letterEl = els.matrixLetter;
  if (!overlay || !letterEl) return;

  const allowed = getAllowedLetters();
  const endAt = performance.now() + 1800;
  overlay.classList.remove("hidden");

  let raf = 0;
  const tick = () => {
    const now = performance.now();
    if (now >= endAt) {
      letterEl.textContent = String(finalLetter || "A").toUpperCase();
      letterEl.classList.remove("pulse");
      // force reflow
      void letterEl.offsetWidth;
      letterEl.classList.add("pulse");
      window.setTimeout(() => {
        overlay.classList.add("hidden");
      }, 450);
      cancelAnimationFrame(raf);
      return;
    }
    letterEl.textContent = allowed[Math.floor(Math.random() * allowed.length)];
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

function getAllowedLetters() {
  const forbidden = new Set(["Q", "W", "Z", "X"]);
  const letters = [];
  for (let c = 65; c <= 90; c++) {
    const ch = String.fromCharCode(c);
    if (!forbidden.has(ch)) letters.push(ch);
  }
  return letters;
}

function wireFormAutosave() {
  const inputs = getCategoryInputs();
  for (const [cat, input] of Object.entries(inputs)) {
    input.addEventListener("input", () => {
      state.localDraft[cat] = String(input.value || "");
      scheduleSaveDraft(cat);
    });
  }
}

function scheduleSaveDraft(category) {
  if (!state.roomId) return;
  if (state.myRole === "S") return;
  const room = state.room;
  const maxPlayers = clampPlayersCount(room?.maxPlayers ?? MIN_PLAYERS);
  const roleKeys = getRoleKeys(maxPlayers);
  const players = ensurePlayersShape(room?.players || {}, maxPlayers);
  const connectedCount = roleKeys.map((r) => players[r]).filter(Boolean).length;
  const enoughPlayers = connectedCount >= maxPlayers;
  if (!enoughPlayers) return;
  if ((room?.status || "") !== "playing") return;
  if (room?.status === "finished") return;

  if (state.saveTimers[category]) clearTimeout(state.saveTimers[category]);
  state.saveTimers[category] = setTimeout(() => {
    saveDraftField(category).catch(showError);
  }, 400);
}

async function saveDraftField(category) {
  if (!state.roomId) return;
  const ref = doc(db, "rooms", state.roomId);
  const value = String(state.localDraft[category] || "");

  // Nested update: drafts.{uid}.{category}
  await updateDoc(ref, {
    [`drafts.${state.uid}.${category}`]: value,
    lastUpdateAt: serverTimestamp(),
  });
}

async function finishRound(roomId) {
  const ref = doc(db, "rooms", roomId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Camera nu mai există.");
    const room = snap.data();

    if ((room.status || "lobby") === "finished") return;

    const maxPlayers = clampPlayersCount(room.maxPlayers ?? MIN_PLAYERS);
    const roleKeys = getRoleKeys(maxPlayers);
    const players = ensurePlayersShape(room.players || {}, maxPlayers);
    const playerUids = roleKeys.map((r) => players[r]).filter(Boolean);
    if (playerUids.length < maxPlayers) throw new Error(`Așteaptă să intre toți jucătorii (${playerUids.length}/${maxPlayers}).`);

    const letter = String(room.letter || "").toUpperCase();
    const categories = Array.isArray(room.categories) ? room.categories : getCategories();

    const matchTotals = room.matchTotals || {};

    const drafts = room.drafts || {};
    const answersByUid = {};
    for (const uid of playerUids) {
      answersByUid[uid] = normalizeAnswers(drafts[uid] || {});
      if (matchTotals[uid] == null) matchTotals[uid] = 0;
    }

    const computed = computeScores({
      letter,
      categories,
      playerUids,
      answersByUid,
      answerSets: state.answerSets,
    });

    const nextMatchTotals = { ...matchTotals };
    for (const uid of playerUids) {
      nextMatchTotals[uid] = Number(matchTotals[uid] || 0) + Number(computed.totals[uid] || 0);
    }

    tx.update(ref, {
      status: "finished",
      finishedAt: serverTimestamp(),
      finishedBy: state.uid,
      matchTotals: nextMatchTotals,
      final: {
        letter,
        categories,
        round: Number.isFinite(room.round) ? room.round : 1,
        maxPlayers,
        players,
        playerUids,
        answers: answersByUid,
        pointsByCategory: computed.pointsByCategory,
        totals: computed.totals,
        matchTotals: nextMatchTotals,
        details: computed.details,
      },
      lastUpdateAt: serverTimestamp(),
    });
  });
}

async function resetRoom(roomId) {
  const ref = doc(db, "rooms", roomId);
  const letter = randomGameLetter();
  const categories = getCategories();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("Camera nu există.");
    const room = snap.data();
    const players = room.players || { P1: "", P2: "" };

    if (players.P1 !== state.uid) throw new Error("Doar Jucătorul 1 poate da reset.");

    const nextRound = (Number.isFinite(room.round) ? room.round : 1) + 1;

    tx.update(ref, {
      status: "lobby",
      round: nextRound,
      letter,
      categories,
      drafts: {},
      left: {},
      startedAt: null,
      startedAtMs: null,
      finishedAt: null,
      finishedBy: "",
      final: null,
      lastUpdateAt: serverTimestamp(),
    });
  });

  setStatus("Reset făcut.");
}

async function leaveRoom() {
  const roomId = state.roomId;
  const role = state.myRole;

  // Mark left in DB (so results persist until both leave).
  if (roomId && role !== "S") {
    await markLeftAndMaybeDelete(roomId);
  }

  if (state.unsubRoom) state.unsubRoom();
  state.unsubRoom = null;
  state.room = null;
  state.roomId = null;
  state.myRole = null;
  clearLocalAnswers();

  const url = new URL(window.location.href);
  url.searchParams.delete("room");
  window.history.replaceState({}, "", url);

  els.roomIdInput.value = "";
  showSetupPanel();
  setStatus("Ieșit din cameră.");
}

function showSetupPanel() {
  els.setupPanel.classList.remove("hidden");
  els.gamePanel.classList.add("hidden");
}

function showGamePanel() {
  els.setupPanel.classList.add("hidden");
  els.gamePanel.classList.remove("hidden");
}

function setStatus(text) {
  if (els.statusText) els.statusText.textContent = text;
  if (els.setupStatusText) els.setupStatusText.textContent = text;
}

function showError(e) {
  const msg = e?.message ? String(e.message) : String(e);
  setStatus(msg);
  console.error(e);
}

function setFormEnabled(enabled) {
  if (!els.answersForm) return;
  for (const input of els.answersForm.querySelectorAll("input")) {
    input.disabled = !enabled;
  }
  els.finishBtn.disabled = !enabled;
}

function clearLocalAnswers() {
  state.localDraft = createEmptyAnswers();
  const inputs = getCategoryInputs();
  for (const input of Object.values(inputs)) {
    if (input) input.value = "";
  }
}

function getCategories() {
  return ["tari", "orase", "munti", "ape", "plante", "animale", "nume"];
}

function createEmptyAnswers() {
  return {
    tari: "",
    orase: "",
    munti: "",
    ape: "",
    plante: "",
    animale: "",
    nume: "",
  };
}

function getCategoryInputs() {
  return {
    tari: document.getElementById("field_tari"),
    orase: document.getElementById("field_orase"),
    munti: document.getElementById("field_munti"),
    ape: document.getElementById("field_ape"),
    plante: document.getElementById("field_plante"),
    animale: document.getElementById("field_animale"),
    nume: document.getElementById("field_nume"),
  };
}

function syncFormFromDraft(draft) {
  // Only fill empty inputs to avoid fighting the user while typing.
  const inputs = getCategoryInputs();
  for (const [cat, input] of Object.entries(inputs)) {
    if (!input) continue;
    const remote = String(draft?.[cat] || "");
    const local = String(state.localDraft?.[cat] || "");
    if (!local && remote && input.value !== remote) {
      input.value = remote;
      state.localDraft[cat] = remote;
    }
  }
}

function normalizeAnswers(obj) {
  const out = createEmptyAnswers();
  for (const cat of getCategories()) {
    out[cat] = String(obj?.[cat] || "").trim();
  }
  return out;
}

function renderResultsIfFinished(room) {
  const isFinished = (room.status || "") === "finished" && room.final;
  els.resultsPanel.classList.toggle("hidden", !isFinished);
  // When finished, keep the form hidden; otherwise let renderRoom() decide.
  if (isFinished) {
    els.answersForm?.classList.add("hidden");
  }
  if (!isFinished) return;

  const final = room.final;
  const maxPlayers = clampPlayersCount(final.maxPlayers ?? room.maxPlayers ?? MIN_PLAYERS);
  const roleKeys = getRoleKeys(maxPlayers);
  const players = final.players || {};
  const uids = roleKeys.map((r) => players[r]).filter(Boolean);
  const totals = final.totals || {};

  const matchTotals = final.matchTotals || room.matchTotals || {};

  const finishIdx = uids.findIndex((uid) => uid === room.finishedBy);
  const finishBy = finishIdx >= 0 ? `Jucător ${finishIdx + 1}` : "—";
  const roundNo = Number.isFinite(final.round) ? final.round : "?";

  const roundParts = uids.map((uid, idx) => `J${idx + 1}=${totals[uid] ?? 0}`);
  const matchParts = uids.map((uid, idx) => `J${idx + 1}=${matchTotals[uid] ?? 0}`);
  els.resultsMeta.textContent = `Runda ${roundNo} • Finish: ${finishBy} • Rundă: ${roundParts.join(" / ")} • Parcurs: ${matchParts.join(" / ")}`;

  els.resultsTable.innerHTML = buildResultsTableHtml(final, room.names || {});
}

async function markLeftAndMaybeDelete(roomId) {
  const ref = doc(db, "rooms", roomId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const room = snap.data();

    const maxPlayers = clampPlayersCount(room.maxPlayers ?? MIN_PLAYERS);
    const roleKeys = getRoleKeys(maxPlayers);
    const players = ensurePlayersShape(room.players || {}, maxPlayers);
    const playerUids = roleKeys.map((r) => players[r]).filter(Boolean);
    const left = room.left || {};

    left[state.uid] = true;

    const finished = (room.status || "") === "finished";
    const allLeft = playerUids.length > 0 && playerUids.every((uid) => Boolean(left[uid]));

    if (finished && allLeft) {
      tx.delete(ref);
    } else {
      tx.update(ref, {
        left,
        lastUpdateAt: serverTimestamp(),
      });
    }
  });
}

function hydratePlayerName() {
  const key = "tomapan_name";
  const existing = localStorage.getItem(key);
  if (existing && typeof existing === "string") {
    state.playerName = existing;
  }
  if (els.playerNameInput) {
    els.playerNameInput.value = state.playerName;
    els.playerNameInput.addEventListener("input", () => {
      state.playerName = normalizePlayerName(els.playerNameInput.value);
      localStorage.setItem(key, state.playerName);
    });
  }
}

function requirePlayerName() {
  const name = normalizePlayerName(els.playerNameInput?.value || state.playerName);
  if (!name) throw new Error("Introdu un nume înainte să creezi/intri.");
  state.playerName = name;
  localStorage.setItem("tomapan_name", name);
}

function normalizePlayerName(v) {
  return String(v || "").trim().replace(/\s+/g, " ").slice(0, 24);
}

function buildResultsTableHtml(final, names) {
  const categories = Array.isArray(final.categories) ? final.categories : getCategories();
  const maxPlayers = clampPlayersCount(final.maxPlayers ?? MIN_PLAYERS);
  const roleKeys = getRoleKeys(maxPlayers);
  const players = final.players || {};
  const uids = roleKeys.map((r) => players[r]).filter(Boolean);
  const answers = final.answers || {};
  const pointsByCategory = final.pointsByCategory || {};
  const totals = final.totals || {};
  const matchTotals = final.matchTotals || {};

  const headerCells = ["<th>Categorie</th>"];
  uids.forEach((uid, idx) => {
    const label = names?.[uid] ? String(names[uid]) : `Jucător ${idx + 1}`;
    headerCells.push(`<th>${escapeHtml(label)}</th>`, "<th>Pct</th>");
  });

  const header = `<tr>${headerCells.join("")}</tr>`;

  const rows = categories
    .map((cat) => {
      const p = pointsByCategory[cat] || {};
      const cells = [];
      for (const uid of uids) {
        const a = answers[uid] || {};
        const vv = escapeHtml(String(a[cat] || ""));
        const pp = p[uid] ?? 0;
        cells.push(
          `<td>${vv || "<span class=\"pill\">—</span>"}</td>`,
          `<td><strong>${pp}</strong></td>`
        );
      }
      return `
        <tr>
          <td><span class="pill">${escapeHtml(prettyCategory(cat))}</span></td>
          ${cells.join("")}
        </tr>
      `;
    })
    .join("");

  const totalCells = ["<th>Total rundă</th>"];
  uids.forEach((uid) => {
    totalCells.push("<th></th>", `<th>${totals[uid] ?? 0}</th>`);
  });

  const matchCells = ["<th>Punctaj parcurs</th>"];
  uids.forEach((uid) => {
    matchCells.push("<th></th>", `<th>${matchTotals[uid] ?? 0}</th>`);
  });

  const footer = `
    <tr>${totalCells.join("")}</tr>
    <tr>${matchCells.join("")}</tr>
  `;

  return `<thead>${header}</thead><tbody>${rows}</tbody><tfoot>${footer}</tfoot>`;
}

function prettyCategory(cat) {
  switch (cat) {
    case "tari":
      return "Țări";
    case "orase":
      return "Orașe";
    case "munti":
      return "Munți";
    case "ape":
      return "Ape";
    case "plante":
      return "Plante";
    case "animale":
      return "Animale";
    case "nume":
      return "Nume";
    default:
      return cat;
  }
}

function escapeHtml(s) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function computeScores({ letter, categories, playerUids, answersByUid, answerSets }) {
  const uids = Array.isArray(playerUids) ? playerUids.filter(Boolean) : [];
  const pointsByCategory = {};
  const totals = Object.fromEntries(uids.map((uid) => [uid, 0]));
  const details = {};

  for (const cat of categories) {
    const values = {};
    const correct = {};
    const normalized = {};

    for (const uid of uids) {
      const v = String(answersByUid?.[uid]?.[cat] || "").trim();
      values[uid] = v;
      const ok = isCorrectAnswer({ letter, category: cat, value: v, answerSets });
      correct[uid] = ok;
      normalized[uid] = ok ? normalizeForCompare(v) : "";
    }

    // Count duplicates among correct answers.
    const freq = new Map();
    for (const uid of uids) {
      const key = normalized[uid];
      if (!key) continue;
      freq.set(key, (freq.get(key) || 0) + 1);
    }

    const points = {};
    for (const uid of uids) {
      const v = values[uid];
      const ok = correct[uid];
      if (!v || !ok) {
        points[uid] = 0;
        continue;
      }
      const key = normalized[uid];
      const count = freq.get(key) || 0;
      points[uid] = count >= 2 ? 5 : 10;
    }

    pointsByCategory[cat] = points;
    for (const uid of uids) {
      totals[uid] += Number(points[uid] || 0);
    }

    details[cat] = Object.fromEntries(
      uids.map((uid) => [uid, { value: values[uid], correct: Boolean(correct[uid]) }])
    );
  }

  return { pointsByCategory, totals, details };
}

function clampPlayersCount(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return MIN_PLAYERS;
  return Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.round(x)));
}

function getRoleKeys(maxPlayers) {
  const mp = clampPlayersCount(maxPlayers);
  const out = [];
  for (let i = 1; i <= mp; i++) out.push(`P${i}`);
  return out;
}

function ensurePlayersShape(players, maxPlayers) {
  const mp = clampPlayersCount(maxPlayers);
  const roleKeys = getRoleKeys(mp);
  const p = players && typeof players === "object" ? { ...players } : {};
  for (const role of roleKeys) {
    if (p[role] == null) p[role] = "";
  }
  // Always keep P1 present as a key for older rooms.
  if (p.P1 == null) p.P1 = "";
  return p;
}

function isCorrectAnswer({ letter, category, value, answerSets }) {
  const raw = String(value || "").trim();
  if (!raw) return false;

  const first = normalizeFirstLetter(raw);
  if (!first || first !== String(letter || "").toUpperCase()) return false;

  const set = answerSets?.[category];
  if (!set) return false;
  return set.has(normalizeForCompare(raw));
}

function normalizeFirstLetter(s) {
  const t = normalizeForCompare(s);
  if (!t) return "";
  return t[0].toUpperCase();
}

function normalizeForCompare(s) {
  return String(s || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function randomGameLetter() {
  const forbidden = new Set(["Q", "W", "Z", "X"]);
  const letters = [];
  for (let c = 65; c <= 90; c++) {
    const ch = String.fromCharCode(c);
    if (!forbidden.has(ch)) letters.push(ch);
  }
  const bytes = new Uint8Array(1);
  crypto.getRandomValues(bytes);
  return letters[bytes[0] % letters.length];
}

async function loadAnswerDb() {
  const res = await fetch("./data/answers.seed.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Nu pot încărca data/answers.seed.json");
  const answerDb = await res.json();

  const answerSets = {};
  for (const cat of getCategories()) {
    const arr = Array.isArray(answerDb?.[cat]) ? answerDb[cat] : [];
    answerSets[cat] = new Set(arr.map((x) => normalizeForCompare(x)));
  }
  return { answerDb, answerSets };
}

function getOrCreateUid() {
  const key = "tomapan_uid";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const uid = cryptoRandomId(20);
  localStorage.setItem(key, uid);
  return uid;
}

function cryptoRandomId(len) {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function generateRoomId() {
  // 6 caractere ușor de dictat
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let id = "";
  for (let i = 0; i < bytes.length; i++) id += chars[bytes[i] % chars.length];
  return id;
}

function normalizeRoomId(value) {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
}

function getRoomIdFromUrl() {
  const url = new URL(window.location.href);
  const room = url.searchParams.get("room");
  return room ? normalizeRoomId(room) : "";
}
