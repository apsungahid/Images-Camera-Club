-- Partners and sponsors shown on the homepage, kept by administrators.
-- logo_key points to a resized WebP copy under UPLOADS_DIR/logos (transparency kept).
CREATE TABLE partners (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'partner' CHECK (kind IN ('sponsor', 'partner')),
  url        TEXT,
  logo_key   TEXT,
  position   INTEGER NOT NULL DEFAULT 0,
  visible    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX partners_order ON partners(kind, position);
