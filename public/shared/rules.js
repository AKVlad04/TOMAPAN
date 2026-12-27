// Regulile comune serverului și interfeței. Listele de aici sunt configurarea jocului.

export const CATEGORIES = [
  { id: "tari", label: "Țări" },
  { id: "orase", label: "Orașe" },
  { id: "munti", label: "Munți" },
  { id: "ape", label: "Ape" },
  { id: "plante", label: "Plante" },
  { id: "animale", label: "Animale" },
  { id: "nume", label: "Nume" },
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
export const MAX_PLAYERS = 10;
export const MAX_NAME = 24;
export const MAX_ANSWER = 60;

export const countFilled = (answers) => Object.values(answers || {}).filter((v) => v.trim()).length;

/** Câte categorii trebuie completate pentru STOP și peste cât timp (ms) scade pragul. */
export function stopRule(elapsedMs, seconds, total) {
  const steps = seconds
    ? [[0, total], [seconds * 500, total - 1], [seconds * 750, total - 2]]
    : [[0, total], [45_000, total - 1], [75_000, total - 2], [120_000, 0]];
  let i = 0;
  while (i + 1 < steps.length && elapsedMs >= steps[i + 1][0]) i++;
  const next = steps[i + 1];
  return {
    need: Math.max(0, steps[i][1]),
    next: next ? { need: Math.max(0, next[1]), inMs: next[0] - elapsedMs } : null,
  };
}
