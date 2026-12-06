-- Search keys now fold "đ" to "d" (src/modules/foods/text.ts). Before, NFD left "đ" alone and the key
-- dropped it as punctuation ("đậu" -> " au"), so records stored with the old key would no longer match a
-- search for "đậu". For the rows that contain đ/Đ, put the folded name, brand and names in front of their
-- search_text, once. In front, so the 2,000-character cap trims the old key, never the folded words (new
-- writes are folded throughout already). NFC first, so decomposed input folds like precomposed ("Đồng" ->
-- "dong"). No other row changes. Run it with the app stopped (the image's AUTO_MIGRATE does that on start),
-- so no old-version writer stores an unfolded key after it: docs/backup-restore.md, Upgrades.
UPDATE "foods"
SET "search_text" = left(btrim(regexp_replace(regexp_replace(lower(translate(normalize(concat_ws(' ', "name", "brand", (SELECT string_agg(v, ' ') FROM jsonb_each_text("names") AS t(k, v))), NFC),
    'àÀáÁảẢãÃạẠăĂằẰắẮẳẲẵẴặẶâÂầẦấẤẩẨẫẪậẬèÈéÉẻẺẽẼẹẸêÊềỀếẾểỂễỄệỆìÌíÍỉỈĩĨịỊòÒóÓỏỎõÕọỌôÔồỒốỐổỔỗỖộỘơƠờỜớỚởỞỡỠợỢùÙúÚủỦũŨụỤưƯừỪứỨửỬữỮựỰỳỲýÝỷỶỹỸỵỴđĐ',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeeeeeeeiiiiiiiiiioooooooooooooooooooooooooooooooooouuuuuuuuuuuuuuuuuuuuuuyyyyyyyyyydd'
  )), '[^a-z0-9%.,+ ]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) || ' ' || "search_text", 2000)
WHERE concat_ws(' ', "name", "brand", "names"::text) ~ '[đĐ]';
--> statement-breakpoint
UPDATE "supplements"
SET "search_text" = left(btrim(regexp_replace(regexp_replace(lower(translate(normalize(concat_ws(' ', "name", "brand"), NFC),
    'àÀáÁảẢãÃạẠăĂằẰắẮẳẲẵẴặẶâÂầẦấẤẩẨẫẪậẬèÈéÉẻẺẽẼẹẸêÊềỀếẾểỂễỄệỆìÌíÍỉỈĩĨịỊòÒóÓỏỎõÕọỌôÔồỒốỐổỔỗỖộỘơƠờỜớỚởỞỡỠợỢùÙúÚủỦũŨụỤưƯừỪứỨửỬữỮựỰỳỲýÝỷỶỹỸỵỴđĐ',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeeeeeeeiiiiiiiiiioooooooooooooooooooooooooooooooooouuuuuuuuuuuuuuuuuuuuuuyyyyyyyyyydd'
  )), '[^a-z0-9%.,+ ]+', ' ', 'g'), '[[:space:]]+', ' ', 'g')) || ' ' || "search_text", 2000)
WHERE concat_ws(' ', "name", "brand") ~ '[đĐ]';
