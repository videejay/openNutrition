-- Search keys now keep Han characters (src/modules/foods/text.ts). Before, every character outside
-- a-z0-9 counted as punctuation to the key, so a name like 鸡胸肉 was stored as an empty key and no
-- Chinese search could ever match it. For the rows whose name, brand or names contain Han characters
-- but whose search_text has none, repair the key once.
--
-- The new key mirrors searchKey exactly: NFD, combining marks stripped, lowercase, ß to ss, đ (and
-- the Đ a C-locale lower() leaves) to d, then everything but a-z 0-9 % . , + space and the Han ranges
-- (iteration mark, extension A, unified ideographs, compatibility) turned into spaces.
--
-- If the old search_text is already a phrase inside the new key (the common case: the old key is the
-- same Latin name without its Han characters), keep the new key alone. Otherwise put the new key in
-- front of the old text, so the 2,000-character cap trims the old key, never the new words, and any
-- legacy alias the new key does not cover stays searchable. Rows whose search_text already carries
-- Han are left alone, so running this again is harmless. Run it with the app stopped (the image's
-- AUTO_MIGRATE does that on start), as 0018: docs/backup-restore.md, Upgrades.
WITH "food_candidates" AS (
  SELECT "id",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize(concat_ws(' ', "name", "brand", (SELECT string_agg(v, ' ') FROM jsonb_each_text("names") AS t(k, v) WHERE v <> "name")), NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "new_key",
    "search_text"
  FROM "foods"
  WHERE concat_ws(' ', "name", "brand", "names"::text) ~ '[々㐀-䶿一-鿿豈-﫿]'
    AND "search_text" !~ '[々㐀-䶿一-鿿豈-﫿]'
)
UPDATE "foods" AS f
SET "search_text" = left(
  CASE
    WHEN btrim(c."search_text") = '' OR position(' ' || btrim(c."search_text") || ' ' in ' ' || c."new_key" || ' ') > 0 THEN c."new_key"
    ELSE btrim(c."new_key" || ' ' || c."search_text")
  END, 2000)
FROM "food_candidates" AS c
WHERE f."id" = c."id";
--> statement-breakpoint
WITH "supplement_candidates" AS (
  SELECT "id",
    btrim(regexp_replace(regexp_replace(translate(replace(lower(regexp_replace(normalize(concat_ws(' ', "name", "brand"), NFD),
      '[̀-ͯ]', '', 'g')), 'ß', 'ss'), 'đĐ', 'dd'),
      '[^a-z0-9%.,+ 々㐀-䶿一-鿿豈-﫿]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) AS "new_key",
    "search_text"
  FROM "supplements"
  WHERE concat_ws(' ', "name", "brand") ~ '[々㐀-䶿一-鿿豈-﫿]'
    AND "search_text" !~ '[々㐀-䶿一-鿿豈-﫿]'
)
UPDATE "supplements" AS s
SET "search_text" = left(
  CASE
    WHEN btrim(c."search_text") = '' OR position(' ' || btrim(c."search_text") || ' ' in ' ' || c."new_key" || ' ') > 0 THEN c."new_key"
    ELSE btrim(c."new_key" || ' ' || c."search_text")
  END, 2000)
FROM "supplement_candidates" AS c
WHERE s."id" = c."id";
