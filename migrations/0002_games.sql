-- Partidele încheiate, scrise o singură dată, cu rezultatele definitive. games.id e dat de cameră la prima rundă.
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL, -- deocamdată doar „classic”
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  rounds INTEGER NOT NULL,
  settings TEXT NOT NULL -- JSON: regulile camerei
);

-- seat e locul din cameră („p1”). user_id lipsește la invitați.
-- rank și outcome (win | draw | loss) lipsesc la cine a abandonat; doar rândurile cu outcome intră în statistici.
CREATE TABLE game_players (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  char INTEGER NOT NULL,
  score INTEGER NOT NULL,
  rounds INTEGER NOT NULL, -- runde jucate de el, nu de cameră
  rank INTEGER,
  outcome TEXT,
  PRIMARY KEY (game_id, seat)
) WITHOUT ROWID;
CREATE UNIQUE INDEX game_players_user ON game_players(user_id, game_id) WHERE user_id IS NOT NULL;

CREATE TABLE game_rounds (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  letter TEXT NOT NULL,
  stopped_by TEXT, -- seat
  PRIMARY KEY (game_id, n)
) WITHOUT ROWID;

-- Punctajul final al fiecărui răspuns; base e punctajul de dinainte de voturi. points > 0 înseamnă corect.
CREATE TABLE game_answers (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat TEXT NOT NULL,
  n INTEGER NOT NULL,
  cat TEXT NOT NULL,
  value TEXT NOT NULL,
  key TEXT, -- același pentru toate variantele aceluiași răspuns
  name TEXT, -- forma din dicționar
  status TEXT NOT NULL,
  points INTEGER NOT NULL,
  base INTEGER NOT NULL,
  ms INTEGER, -- de la începutul rundei
  fast INTEGER NOT NULL, -- insigna „Cel mai rapid”
  PRIMARY KEY (game_id, seat, n, cat)
) WITHOUT ROWID;

-- Doar verdictul: voturile nu se păstrează, nici numărate, fiindcă în doi jucători numărul ar spune cine a votat.
CREATE TABLE game_contests (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  i INTEGER NOT NULL,
  cat TEXT NOT NULL,
  key TEXT NOT NULL,
  verdict TEXT NOT NULL, -- accepted | rejected | tie
  by_seat TEXT, -- cine a contestat; nu se arată celorlalți
  outcome TEXT NOT NULL, -- pentru cine a contestat: won | lost | tie
  PRIMARY KEY (game_id, n, i)
) WITHOUT ROWID;
