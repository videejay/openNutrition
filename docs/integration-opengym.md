# openGym integration

openNutrition and openGym stay separate applications with separate databases and deployments. Neither reads
the other's database. They may talk later through documented, versioned HTTP APIs with explicit user consent.

## What exists today

- **Stable identifiers**: users and all records use UUIDs that never change.
- **Versioned API**: everything lives under `/api/v1`. Additive changes stay in v1; breaking changes get v2.
- **Scoped personal access tokens**: Settings → Connected apps creates a token. The person picks its scopes:
  `summary:read` (the default: daily totals, body weight, fasting timer, no foods) and/or `coach:read` (the
  coach view at `GET /api/v1/share`: totals, foods eaten, day notes, weight, measurements, check-ins). It is
  shown once, stored as SHA-256, revocable, and refused everywhere its scopes do not reach.
  `POST /api/v1/me/tokens` (session only) takes `{ "name": "…", "scopes": ["summary:read"] }`. Only the
  self-grantable scopes `summary:read` and `coach:read` are accepted; anything else (unknown, empty list)
  answers **400**. Duplicates collapse. `GET /api/v1/me/tokens` lists each token with its `scopes`.
- **Shareable summary** (`GET /api/v1/integration/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`,
  `Authorization: Bearer on_…`):

```json
{
  "schema": "opennutrition.summary.v1",
  "subject": { "id": "uuid" },
  "range": { "from": "2026-10-01", "to": "2026-10-07" },
  "units": { "energy": "kcal", "mass": "g", "weight": "kg" },
  "days": [
    { "date": "2026-10-05", "energy": 2512, "protein": 171, "carbohydrate": 280, "fat": 74, "fibre": 31.5,
      "complete": true, "estimatedShare": 0.1, "targets": { "energy": 2600, "protein": 170, "fibre": 36 } }
  ],
  "bodyWeights": [{ "date": "2026-10-05", "weightKg": 82.1 }]
}
```

Only logged days appear. `complete: false` means at least one entry lacked energy, so the value is a lower
bound. No food names, photos or supplement details are exposed.

### Additive fields (v1 stays v1)

- `days[].fibre` (grams, or `null` when no entry that day carried fibre) and `days[].targets.fibre` (grams,
  `null` when no fibre target is set). Added in 0.3.3; older servers leave both out.

- `days[].proteinMeals` (integer 0 to 12): the meals that day (drinks left out) that reached the protein-meal
  threshold, the same count as the dots on Today: 0.4 g per kg of the latest weigh-in in the 90 days before
  that day, at least 20 g; without a weight a quarter of that day's protein target. The field is **left out**
  (never `null`) when neither is known, so a client never reads "no weight" as "no protein meals".
- `fasting` (top level), only while the fasting timer is on, left out otherwise:

```json
"fasting": {
  "enabled": true, "goalHours": 16,
  "startedAt": "2026-11-03T20:00:00.000Z",
  "last": { "start": "2026-11-02T20:00:00.000Z", "end": "2026-11-03T12:00:00.000Z" },
  "window": { "opensAt": "2026-11-03T12:00:00.000Z", "closesAt": "2026-11-03T20:00:00.000Z" }
}
```

  `startedAt` is the running fast (`null` when none runs), `last` the most recent finished one (or `null`).
  `window` is only sent while no fast runs and the goal is under 24 hours: the end of the last fast plus
  `24 - goalHours` hours.

## Linking openGym with a code

openGym (1.4.5 and later, `frontend/src/lib/sister-nutrition.js`; contract in openGym's
`docs/dev/SISTER_APPS.md`) reads the summary above. Instead of copying a token:

1. openNutrition, Settings → Your data → Connected apps → **Link openGym** calls
   `POST /api/v1/integration/pair` (session only) and shows the answer `{ code, expiresAt, scopes }`: 8
   characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, valid 10 minutes, single use, scope `summary:read`,
   stored as SHA-256 in `pair_codes` (migration 0016). A new code replaces the person's unused one.
   `GET /api/v1/integration/pair` answers `{ state: none | waiting | used | expired }` for the latest code,
   so the sheet says "Linked" by itself.
2. openGym, Settings → Integrations → Sister apps → openNutrition, takes the address and the code and sends

   ```http
   POST /api/v1/integration/pair/redeem
   Content-Type: application/json

   { "code": "GYM12345", "app": "opengym", "scopes": ["summary:read"] }
   ```

   Spaces and dashes are ignored, case too. A valid code answers `200 { "token": "on_…", "scopes": ["summary:read"] }`
   and creates an `api_tokens` row named "openGym" (listed under Connected apps, revocable). A wrong, used
   or expired code answers **401**; asking for scopes the code does not carry answers **400** and leaves the
   code usable. The route is public and rate limited per address (10 tries per 15 minutes).
3. openGym reads the summary with that token. Pasting a token from "Create token" still works the same.

## CORS

The openGym phone apps call from native code, no CORS involved. The openGym **web** app runs on its own origin,
so `GET /api/v1/integration/summary` and `POST /api/v1/integration/pair/redeem` (and their `OPTIONS`
preflight) answer with

```
Access-Control-Allow-Origin: <the request's Origin, when it is on the allow-list>
Access-Control-Allow-Headers: Authorization, Content-Type
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Max-Age: 600
Vary: Origin
```

The allow-list is `INTEGRATION_ORIGINS` (comma separated origins), else the origin of `OPENGYM_URL`. With
neither set, any http(s) origin may call these routes (they take a pairing code or a token, never a cookie,
so a list adds nothing but setup). `*` in the list is
ignored, and there is no `Allow-Credentials`: a browser never sends or reads a session cookie through these
routes. Errors carry the headers too, so openGym can tell "revoked" (401) from "unreachable".

## Possible flows

1. **openGym reads nutrition** (built, see above): a pairing code or a pasted token. openGym shows protein and energy next to training load,
   and can use body weight for bodyweight exercises. Revoking the token ends access.
2. **openNutrition reads training summaries**: the mirror image, with openGym exposing a
   `workout.summary.v1` (date, duration, volume, estimated energy) behind its own scoped token. openNutrition
   would display it, never add it to targets automatically.
3. **Body weight in one place**: one app is the writer for a given user (their choice); the other reads.
   No two-way sync of the same field, so there are no merge conflicts.

## Identity

- **Now**: separate accounts. An optional link table (`external_identities`: user_id, provider, external
  subject, scopes, consented_at, revoked_at) would store which openGym account a user connected; it is not
  needed for token-based reads and is not created yet.
- **Later, shared sign-in**: both apps act as OpenID Connect relying parties of one identity provider the
  operator runs (Authelia, Authentik, Keycloak, Zitadel). Users then sign in once; each app still keeps its own
  user table keyed by the OIDC subject. Data sharing still needs the scoped consent above; signing in to both
  apps does not imply sharing.
- Not done on purpose: shared session cookies across apps, one app trusting the other's user ids, or a shared
  database. These couple the apps and widen the blast radius of a bug in either.

## Rules for any new endpoint

- Versioned path, documented schema name (`opennutrition.<thing>.v<N>`), additive evolution.
- Its own scope; least data needed; read-only unless there is a clear reason.
- Consent is per user, visible in Settings, revocable, and logged (`last_used_at`).
- Rate limited and covered by tests for scope enforcement and isolation (see `tests/integration/analytics.test.ts`).


## Body weight from openGym (implemented)

The other direction already works: openNutrition reads weigh-ins from openGym.

1. Settings, Your data, openGym: "Find" probes `OPENGYM_URL`, then `gym.<domain>` and
   `opengym.<domain>` next to `APP_URL`, and accepts a server whose public `/api/health` and
   `/api/config` answer like openGym.
2. The user creates a pairing code in openGym (Settings, Account, "Pair the mobile app") and
   types it in. openNutrition redeems it at `POST /api/pair/redeem` for the same session token a
   paired phone gets, and keeps it server side (`opengym_links`).
3. Sync reads `GET /api/me` (which renews the token once it is past half its life) and
   `GET /api/data`, and copies `state.bodyweight` (`{ d, w }`, converted from lb when
   `state.unit` is `lb`) into `body_weights` with `source = 'opengym'`.

Rules: a weight entered in openNutrition is never overwritten; imported rows follow openGym
(changed values are updated, removed weigh-ins are removed). Sync runs on demand and by itself
when Stats loads and the last sync is older than three hours. openGym's weight goal (`targetW`) comes along and replaces the goal here while linked; clearing it in openGym clears a goal that came from there. Disconnecting can remove the
imported rows. "Sign out everywhere" in openGym ends the link; the next sync then asks to pair
again. openGym is never written to.
