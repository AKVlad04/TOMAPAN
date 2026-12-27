-- Conturile permanente. users.id nu se schimbă și nu se refolosește: tot ce va ține de un jucător
-- (statistici, prieteni, monede, cosmetice) stă în tabele separate, legate prin user_id.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE, -- doar ASCII, deci NOCASE ajunge
  name TEXT NOT NULL,
  char INTEGER NOT NULL,
  profile_visible INTEGER NOT NULL DEFAULT 1,
  searchable INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Separat de profil, ca nicio interogare de profil să nu atingă parola.
CREATE TABLE credentials (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password TEXT NOT NULL, -- scrypt$N$r$p$salt$hash
  updated_at INTEGER NOT NULL
);

-- id este SHA-256 al tokenului din cookie: cine citește baza de date nu poate intra în conturi.
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
