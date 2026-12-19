-- Full-text index over datasheet passages (SQLite FTS5, external content = datasheet_chunks).
-- Accents are folded and English plurals stemmed, so "température" matches "temperature" and "deck" matches "decks".
CREATE VIRTUAL TABLE `datasheet_fts` USING fts5(text, content='datasheet_chunks', content_rowid='id', tokenize='porter unicode61 remove_diacritics 2');
--> statement-breakpoint
CREATE TRIGGER `datasheet_chunks_ai` AFTER INSERT ON `datasheet_chunks` BEGIN
  INSERT INTO datasheet_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER `datasheet_chunks_ad` AFTER DELETE ON `datasheet_chunks` BEGIN
  INSERT INTO datasheet_fts(datasheet_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
--> statement-breakpoint
CREATE TRIGGER `datasheet_chunks_au` AFTER UPDATE ON `datasheet_chunks` BEGIN
  INSERT INTO datasheet_fts(datasheet_fts, rowid, text) VALUES ('delete', old.id, old.text);
  INSERT INTO datasheet_fts(rowid, text) VALUES (new.id, new.text);
END;
--> statement-breakpoint
INSERT INTO datasheet_fts(datasheet_fts) VALUES ('rebuild');
