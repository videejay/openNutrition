-- 0021 repairs search_text after 0019 (0020 is the saved-meal column). 0019 was already merged into release-0.3.2 before its
-- Han range was corrected, and drizzle only compares a migration's timestamp, not its SQL text:
-- a database that ran the old 0019 will never rerun a changed 0019. This migration has a new tag and
-- a new "when", so every database runs it once.
--
-- It also takes the range from BMP-only to every CJK block through U+323AF (extensions B-H, I and
-- the compatibility supplement), and rewrites the old keys that kept U+A000-U+F8FF (Yi, Hangul,
-- private use) because the old range accidentally treated those as Han.
--
-- The ranges mirror src/modules/foods/scripts.ts. Kana and Hangul are declared there for the future
-- Japanese and Korean packs; this migration does not enable them.
--
-- Idempotent: the second CASE keeps an old key that already contains the new key, so a second run
-- does not duplicate aliases. Run with the app stopped, as 0019: docs/backup-restore.md, Upgrades.
WITH "food_candidates" AS (
  SELECT "id",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize(concat_ws(' ', "name", "brand", (SELECT string_agg(v, ' ') FROM jsonb_each_text("names") AS t(k, v) WHERE v <> "name")), NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿𠀀-𲎯]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "new_key",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize("search_text", NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿𠀀-𲎯]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "old_key"
  FROM "foods"
  WHERE concat_ws(' ', "name", "brand", "names"::text) ~ '[々㐀-䶿一-鿿豈-﫿𠀀-𲎯]'
     OR concat_ws(' ', "name", "brand", "names"::text) ~ '[ꀀ-]'
     OR "search_text" ~ '[ꀀ-]'
)
UPDATE "foods" AS f
SET "search_text" = left(
  CASE
    WHEN btrim(c."old_key") = '' OR position(' ' || btrim(c."old_key") || ' ' in ' ' || c."new_key" || ' ') > 0 THEN c."new_key"
    WHEN position(' ' || btrim(c."new_key") || ' ' in ' ' || btrim(c."old_key") || ' ') > 0 THEN c."old_key"
    ELSE btrim(c."new_key" || ' ' || c."old_key")
  END, 2000)
FROM "food_candidates" AS c
WHERE f."id" = c."id";
--> statement-breakpoint
WITH "supplement_candidates" AS (
  SELECT "id",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize(concat_ws(' ', "name", "brand"), NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿𠀀-𲎯]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "new_key",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize("search_text", NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿𠀀-𲎯]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "old_key"
  FROM "supplements"
  WHERE concat_ws(' ', "name", "brand") ~ '[々㐀-䶿一-鿿豈-﫿𠀀-𲎯]'
     OR concat_ws(' ', "name", "brand") ~ '[ꀀ-]'
     OR "search_text" ~ '[ꀀ-]'
)
UPDATE "supplements" AS s
SET "search_text" = left(
  CASE
    WHEN btrim(c."old_key") = '' OR position(' ' || btrim(c."old_key") || ' ' in ' ' || c."new_key" || ' ') > 0 THEN c."new_key"
    WHEN position(' ' || btrim(c."new_key") || ' ' in ' ' || btrim(c."old_key") || ' ') > 0 THEN c."old_key"
    ELSE btrim(c."new_key" || ' ' || c."old_key")
  END, 2000)
FROM "supplement_candidates" AS c
WHERE s."id" = c."id";
