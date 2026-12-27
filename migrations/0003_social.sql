ALTER TABLE users ADD COLUMN invisible INTEGER NOT NULL DEFAULT 0;

-- Ce simte user_id față de other_id: request (cerere trimisă), friend (câte un rând în fiecare sens) sau block.
CREATE TABLE links (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, other_id)
) WITHOUT ROWID;
CREATE INDEX links_other ON links(other_id, kind);
