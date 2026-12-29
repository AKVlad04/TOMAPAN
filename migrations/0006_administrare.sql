-- M8.2: dicționarul administrat, propunerile, panoul de administrare. Dicționarul de bază rămâne în cod (data/*.json);
-- aici stau doar modificările administratorului, deci o regenerare a bazei nu le atinge.
ALTER TABLE users ADD COLUMN suspended_at INTEGER; -- cont suspendat: nu mai poate intra, datele rămân
ALTER TABLE users ADD COLUMN temp_until INTEGER; -- parolă temporară, dată de administrator, valabilă până atunci

-- Crește la fiecare modificare din words sau categories: camerele recitesc doar când s-a schimbat ceva.
CREATE TABLE dictionary (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL);
INSERT INTO dictionary (id, version) VALUES (1, 1);

-- Un rând ține o entitate întreagă. Cu id-ul uneia din bază, o înlocuiește: denumire, aliasuri, stare.
CREATE TABLE words (
  cat TEXT NOT NULL,
  id TEXT NOT NULL, -- cheia entității, aceeași în answer_reports.key și game_answers.key
  name TEXT NOT NULL,
  aliases TEXT NOT NULL, -- JSON: formele acceptate în plus
  enabled INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL, -- baza | propunere | manual
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (cat, id)
) WITHOUT ROWID;

-- Categoriile de Maraton adăugate sau schimbate; restul sunt în public/shared/categories.js.
CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  one TEXT NOT NULL,
  domain TEXT NOT NULL,
  kind TEXT NOT NULL, -- inchisa | extinsa | deschisa
  art TEXT NOT NULL,
  active INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) WITHOUT ROWID;

-- Răspunsuri necunoscute din partide. Nu devin valabile fără aprobarea administratorului.
CREATE TABLE proposals (
  cat TEXT NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL, -- prima formă scrisă
  voted INTEGER NOT NULL, -- 1 = acceptat prin vot, 0 = trecut necontestat într-o categorie deschisă
  status TEXT NOT NULL DEFAULT 'nou', -- nou | aprobat | respins
  seen INTEGER NOT NULL DEFAULT 0,
  games INTEGER NOT NULL DEFAULT 0,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (cat, key)
) WITHOUT ROWID;
CREATE INDEX proposals_queue ON proposals(status, voted, games);

-- De unde vin numerele de mai sus: o cameră poate retrimite aceeași rundă fără să le umfle.
CREATE TABLE proposal_uses (
  cat TEXT NOT NULL,
  key TEXT NOT NULL,
  game TEXT NOT NULL,
  n INTEGER NOT NULL, -- runda
  written TEXT NOT NULL,
  uses INTEGER NOT NULL,
  PRIMARY KEY (cat, key, game, n, written)
) WITHOUT ROWID;

ALTER TABLE answer_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'nou'; -- nou | rezolvat | ignorat
CREATE INDEX answer_reports_status ON answer_reports(status, created_at);

-- Ce a făcut administratorul. changes: JSON [{ t, key, before, after }], fără parole sau tokenuri.
CREATE TABLE admin_log (
  n INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  admin TEXT NOT NULL,
  action TEXT NOT NULL,
  what TEXT NOT NULL,
  changes TEXT NOT NULL,
  undone_at INTEGER
);

CREATE INDEX games_ended ON games(ended_at);
