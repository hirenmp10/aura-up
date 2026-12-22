-- Encrypted snapshots only. Keep a generation after deletion to reject stale writers.
CREATE TABLE IF NOT EXISTS report_vaults (
  owner TEXT PRIMARY KEY,
  generation TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  records TEXT NOT NULL DEFAULT '[]' CHECK(length(records)<=500000)
);
