-- The FEEDBACK database (Cloudflare D1): answers to "Was this chapter useful?" and their notes.
-- Run once in the D1 database's Console in the Cloudflare dashboard (see README, "Visitor statistics").
-- No IP address, name or email is stored. `token` lets the optional note join its answer;
-- it is cleared as soon as the note arrives. `done` is for marking a note as dealt with.
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  created TEXT NOT NULL DEFAULT (datetime('now')),
  page TEXT NOT NULL,
  lang TEXT NOT NULL,
  useful INTEGER NOT NULL,
  note TEXT,
  token TEXT,
  done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS feedback_token ON feedback (token);
CREATE INDEX IF NOT EXISTS feedback_page ON feedback (page);
