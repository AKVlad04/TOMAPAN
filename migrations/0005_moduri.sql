-- Jocurile noi: `i` ține mai multe răspunsuri ale aceluiași jucător la o categorie (Maraton), `bonus` punctele din serii (Fulger).
-- Cheia primară nu se poate schimba pe loc, deci tabelul se copiază. Partidele vechi rămân la fel, cu i = 0 și bonus = 0.
-- game_rounds.letter: la Fulger, cele șapte litere în ordinea categoriilor; la Maraton, gol. La Unic, points = 0 poate însemna și corect, dar comun.
CREATE TABLE game_answers_new (
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seat TEXT NOT NULL,
  n INTEGER NOT NULL,
  cat TEXT NOT NULL,
  i INTEGER NOT NULL DEFAULT 0,
  value TEXT NOT NULL,
  key TEXT,
  name TEXT,
  status TEXT NOT NULL,
  points INTEGER NOT NULL,
  base INTEGER NOT NULL,
  bonus INTEGER NOT NULL DEFAULT 0,
  ms INTEGER,
  fast INTEGER NOT NULL,
  PRIMARY KEY (game_id, seat, n, cat, i)
) WITHOUT ROWID;
INSERT INTO game_answers_new (game_id, seat, n, cat, value, key, name, status, points, base, ms, fast)
  SELECT game_id, seat, n, cat, value, key, name, status, points, base, ms, fast FROM game_answers;
DROP TABLE game_answers;
ALTER TABLE game_answers_new RENAME TO game_answers;
