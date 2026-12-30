// Regulile comune serverului și interfeței. Listele de aici sunt configurarea jocului.

export const CATEGORIES = [
  { id: "tari", label: "Țări", one: "Țară" },
  { id: "orase", label: "Orașe", one: "Oraș" },
  { id: "munti", label: "Munți", one: "Munte" },
  { id: "ape", label: "Ape", one: "Apă" },
  { id: "plante", label: "Plante", one: "Plantă" },
  { id: "animale", label: "Animale", one: "Animal" },
  { id: "nume", label: "Nume", one: "Nume" },
];

export const LETTERS = {
  normal: "ABCDEFGILMNOPRSTUV",
  dificil: "ABCDEFGHIJKLMNOPRSTUVY",
};

// 0 = nelimitat (runde, timp) sau fără grație.
export const SETTINGS = {
  rounds: { options: [3, 5, 7, 10, 15, 0], default: 5 },
  seconds: { options: [30, 60, 90, 120, 0], default: 60 },
  grace: { options: [0, 3, 5, 10], default: 5 },
  difficulty: { options: ["normal", "dificil"], default: "normal" },
};

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10; // cât încape într-o cameră; fiecare joc își poate pune limita lui, în games.js
export const CHARACTERS = 18; // câte personaje sunt; ordinea lor nu se schimbă, conturile țin minte numărul
export const MAX_NAME = 24;
export const MAX_ANSWER = 60;
/** Sub atâtea runde, o categorie sau o literă nu poate fi încă „cea mai bună”. */
export const ENOUGH = { category: 5, letter: 3 };
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,19}$/i;
export const PASSWORD = { min: 8, max: 128 };

export const cleanName = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
export const isChar = (c) => Number.isInteger(c) && c >= 0 && c < CHARACTERS;

/** Reacțiile din lobby; cadrele lor sunt în public/guy3d.js, în aceeași ordine. */
export const REACTIONS = ["Salut", "Râs", "Inimă", "Ochelari", "Provocare", "Aplauze", "Somn", "Furie"];

/** Răspuns găsit direct în dicționar, inclusiv printr-un alias: niciun vot nu îl atinge, poate fi doar raportat. */
export const inDictionary = (c) => c.status === "valid" && !c.agreed;
/** Ce poate fi pus la vot: corecturile automate, răspunsurile necunoscute și cele acceptate de jucători într-o rundă trecută. */
export const canContest = (c) => c.status === "corrected" || c.status === "unknown" || Boolean(c.agreed);
/** De ce se poate raporta un răspuns din dicționar. */
export const REASONS = { category: "Categorie greșită", name: "Denumire incorectă", alias: "Alias greșit", other: "Alt motiv" };
export const MAX_NOTE = 200; // explicația opțională de la „Alt motiv”

/** Corect: după vot, iar fără vot, după dicționar. `provisional`: necunoscut, dar trecut într-o categorie deschisă. */
export const isRight = ({ status, voted, provisional }) => voted ?? (status === "valid" || status === "corrected" || Boolean(provisional));
/** Răspunsurile unei categorii ca perechi [jucător, celulă]: câte una de om, iar la Maraton oricâte. */
export const entriesOf = (cells, cat) => Object.entries(cells[cat]).flatMap(([id, c]) => [c].flat().map((x) => [id, x]));

/** Ritmul prezentării unei categorii (secunde): titlul, fiecare jucător, bonusul de 20 dacă există, seria de la Fulger, apoi punctele proprii. */
export const REVEAL = { intro: 1.4, single: 1.55, bonus: 1.1, streak: 2.6, finish: 0.44 };
export const revealMs = (players, bonus, streak) => (REVEAL.intro + players * REVEAL.single + (bonus ? REVEAL.bonus : 0) + (streak ? REVEAL.streak : 0) + REVEAL.finish) * 1000;
/** Cât ține prezentarea în curs; Maratonul își calculează singur durata. */
export const lengthOf = (reveal, players) => reveal.ms ?? revealMs(players, reveal.bonus, reveal.streak);

/** Fulger: cât e deschisă o categorie. */
export const FLASH_MS = 5000;

/** Maraton, alegerea categoriei (ms): intrarea benzilor, votul, rezultatul lui, numărătoarea; câte opțiuni și de câte ori se pot cere altele. */
export const CHOICE = { lead: 700, ms: 10_000, show: 2600, ready: 3500, options: 3, rerolls: 3 };
/** Maraton: prezentarea trece prin toate răspunsurile odată, în trei valuri; durata crește puțin cu numărul lor. */
export const MAX_WORDS = 100; // răspunsurile unui jucător într-o rundă
export const waveOf = (c) => (!isRight(c) ? "wrong" : c.points === 5 ? "common" : "unique");
export function wavesOf(results) {
  const n = { wrong: 0, common: 0, unique: 0 }, common = new Set();
  for (const cat in results.cells) for (const [, c] of entriesOf(results.cells, cat)) {
    if (c.repeat) continue;
    const wave = waveOf(c);
    if (wave !== "common") n[wave]++;
    else if (!common.has(c.id)) { common.add(c.id); n.common++; } // un răspuns comun apare o dată, cu toți autorii lui
  }
  let at = 1800;
  const waves = Object.entries(n).filter(([, k]) => k).map(([kind, k]) => {
    const wave = { kind, n: k, at, ms: Math.min(6000, 2600 + k * 90) };
    at += wave.ms;
    return wave;
  });
  return { waves, ms: at + 1600 };
}

/** Telepatie: cât se scrie (ms), punctele pentru fiecare potrivire, din câte în câte runde la rând vine bonusul perechii și cât e. */
export const MIND = { ms: 7000, points: 10, every: 3, bonus: 5 };
/** Ce răspuns e, după dicționar și după ce au unit jucătorii prin vot. */
export const rootOf = (c) => c.same ?? c.id;
/** Cine s-a potrivit cu cine: [[id-uri]], grupurile mari întâi. */
export function groupsOf(row) {
  const all = new Map();
  for (const [id, c] of Object.entries(row)) if (isRight(c)) all.set(rootOf(c), [...(all.get(rootOf(c)) ?? []), id]);
  return [...all.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
}
/** Prezentarea la Telepatie: fiecare răspuns pe rând, apoi fiecare grup se strânge, apoi momentul în care s-au potrivit toți. Timpii în ms. */
export function mindPlan({ cells, order }, cat) {
  const said = order[cat].filter((id) => cells[cat][id].status !== "empty"), step = said.length > 6 ? 650 : 850, groups = groupsOf(cells[cat]);
  const pull = 1000 + said.length * step + 500, perfect = groups[0]?.length === order[cat].length;
  const end = pull + groups.length * 1500;
  return { say: said.map((id, i) => ({ id, at: 1000 + i * step })), groups: groups.map((ids, i) => ({ ids, at: pull + i * 1500 })), perfect: perfect ? end : null, ms: end + (perfect ? 3400 : 500) };
}

export const countFilled = (answers) => Object.values(answers || {}).filter((v) => v.trim()).length;

/** Câte categorii trebuie completate pentru STOP și peste cât timp (ms) scade pragul. */
export function stopRule(elapsedMs, seconds, total) {
  const steps = seconds
    ? [[0, total], [seconds * 500, total - 1], [seconds * 750, total - 2]]
    : [[0, total], [45_000, total - 1], [75_000, total - 2], [120_000, 0]];
  let i = 0;
  while (i + 1 < steps.length && elapsedMs >= steps[i + 1][0]) i++;
  // Cu o singură categorie nu are ce să scadă: STOP cere răspunsul.
  const next = total > 1 && steps[i + 1], least = total > 1 ? 0 : 1;
  return {
    need: Math.max(least, steps[i][1]),
    next: next ? { need: Math.max(0, next[1]), inMs: next[0] - elapsedMs } : null,
  };
}
