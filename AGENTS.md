# read2burn

One-time secret sharing service (Express 4 + EJS + NeDB, Node 24, no build step).
A secret is encrypted server-side, **all key material goes into the share URL only**, and the
stored ciphertext is deleted after the first read or after the retention period (default 100 days).

## Commands

- `npm test` — tests (`node --test`). Most start the app in-process (`start()` on port 0, temp data dir, logging silent); tests needing a `--require` preload, real signals or captured logs spawn `node app.js`
- `node app.js` / `npm start` — run locally on port 3300 (all env vars are documented in `README.md` and parsed in `lib/config.js`)
- `npm run migrate` — run migrations without starting the server

## Layout

- `app.js` — composition root only: `start(config)` opens the DB, runs migrations, ensures indexes, builds the app, listens, schedules the purge, handles SIGTERM. `createApp(deps)` builds the Express app. Nothing requires `app.js`.
- `lib/config.js` — all env parsing/validation (fail fast); `lib/logger.js` — JSON-line logger; `lib/db.js`; `lib/migrate.js` (umzug, state in the data dir); `lib/share-url.js` (no rate limiter yet)
- `lib/crypto/` — `CryptorFactory`, `CryptorV2` (decrypt-only legacy), `CryptorV3` (current)
- `services/secrets.js` — secret lifecycle: create (+ collision retry), exists, reveal (atomic claim → decrypt → always remove + compact), purge
- `routes/index.js` — thin HTTP layer: parse, validate, call the service, render
- `views/index.ejs` — the only view; `public/javascripts/app.js` — all client JS (no inline scripts/styles: CSP); `locales/{en,de}.js` — i18n strings
- `migrations/` — umzug migrations; receive `{ db, legacyDataDir, logger }` as parameter, must be idempotent. They run *before* the unique `key` index is created (migration 03 removes duplicates). `legacyDataDir` is the fixed `<app>/data`; never scan the directory that holds `READ2BURN_DB_FILE`
## Security invariants (never break these without an explicit user decision)

1. **The server never persists or logs decryption material.** Only the 8-char lookup `key` and the ciphertext are stored. Never log `req.url`, `req.query`, `req.body`, the `id`, the secret, or whole DB documents.
2. **Read-once is enforced by the atomic claim** `update({key, consumed: {$ne: true}}, {$set: {consumed: true}})`; decrypt only *after* a successful claim, then remove + compact — also when decryption fails.
3. **Two-step reveal:** GET `/?id=…` must never consume a secret (link previews and mail scanners follow GETs). Only POST with `show` reveals.
4. **Wire formats are frozen.** V2 (72-char id, AES-256-CBC) and V3 (68-char id, AES-256-GCM, payload `cipherHex:tagHex`) must keep decrypting existing links. Format changes = a new `CryptorV4`.
5. **Uniform failure response:** "does not exist", "already read", and "decryption failed" all render the same `ERR_NO_SUCH_ENTRY` page.
6. **Randomness only from `crypto.randomBytes`**, never `Math.random`.
7. **EJS output uses `<%= %>`**; `<%- %>` is forbidden for anything request- or DB-derived. No inline `<script>`, `style=` or `on*=` in views (the CSP blocks them).
8. Single-instance by design (NeDB file store) — do not suggest horizontal scaling without a storage abstraction.

## Project skills

Skills live in `.agents/skills/<name>/SKILL.md` (Agent Skills format: YAML frontmatter + Markdown).
If your agent does not load skills automatically, **read the matching `SKILL.md` before working in that area**:

| Skill | Read before… |
|---|---|
| `crypto-change` | touching encryption, id format, `Cryptor*` classes, randomness |
| `secret-lifecycle` | changing create/reveal/delete/expiry, DB queries, migrations, logging |
| `http-hardening` | changing routes, middleware, views, client JS, headers, env config |
| `dependency-security` | editing `package*.json`, `docker/`, `.github/workflows/` |
| `security-tests` | adding or changing tests for security behaviour |
| `security-audit` | a full-project security audit (run only on explicit request) |
