---
name: secret-lifecycle
description: Best practices for handling sensitive data (secrets, tokens, credentials, personal data) across its lifecycle in Node.js apps - creation, storage, one-time use, concurrency, deletion, retention/expiry, migrations, and logging. Use when changing how sensitive data is stored, consumed, deleted or logged, writing DB queries or migrations for it, or adding logging.
---

# Sensitive data lifecycle and persistence

Check the project's `AGENTS.md`/`CLAUDE.md` for the concrete lifecycle contract and invariants.
Those take precedence over this generic guidance.

## Storage

1. **Store the minimum.** Don't store plaintext secrets, decryption keys, or metadata you don't need (IP addresses, user agents, full tokens). Where possible, store only a lookup key and ciphertext, so a DB leak is useless without material held elsewhere.
2. **Store tokens hashed.** API tokens, reset links and session IDs are stored as a hash (SHA-256 is fine for high-entropy random tokens), and compared with `crypto.timingSafeEqual`.
3. **Enforce uniqueness in the DB** (unique indexes), not just in application code, and handle collisions with a bounded retry.

## One-time use and concurrency

- **Consume atomically.** "Read once" or "use once" must be a single conditional write (`UPDATE … WHERE used = false`, `findOneAndUpdate({used: {$ne: true}}, …)`), and you act only if exactly one row/document was affected. A separate read-then-write lets two concurrent requests both succeed.
- **Claim before use.** Decrypt, redeem or act only *after* a successful claim.
- **Reads don't change state.** GET/preview/confirm steps must not consume anything.
- **Uniform failure.** Not found, already used, expired, and decryption/verification failure all return the same response, so attackers can't probe state.

## Deletion and retention

- **Make deletion physical.** Append-only or log-structured stores (NeDB, LSM engines, SQLite without `VACUUM`, soft-delete columns) keep data on disk after `remove()`. Compact, vacuum or overwrite as the store requires, and remember backups and replicas.
- **Define and enforce retention.** Expire data with a scheduled job or TTL index. Keep the retention period in one config value and in sync with user-facing text and docs.
- Test that deleted or expired data can't be retrieved through any path.

## Logging

Allowed: event names, counts, durations, error *types*/codes, non-sensitive IDs.
Forbidden: secrets, tokens, passwords, keys, request bodies, full URLs/query strings when they can carry tokens, auth headers, cookies, and whole DB documents or error objects that may embed them.

- Don't add request loggers (`morgan`, pino-http, etc.) that record full URLs or headers without redaction.
- Prefer structured logging with an explicit field allow-list or redaction config.
- Treat crash reports, APM, and error trackers as logs too.

## Migrations

- **Idempotent.** Migrations may be re-run (lost state file, recreated container), so each one must be safe to run twice.
- **Ordered with startup.** Await migrations before serving traffic, or make them safe against concurrent requests.
- **Side-effect free imports.** Migrations shouldn't boot the HTTP server, cron jobs, or other app side effects; import only what they need.
- Migrations that delete sensitive data must also compact/vacuum.

## Deployment shape

Embedded or file-based stores (NeDB, SQLite, in-memory locks) give atomicity only within one process. Running several instances on one store breaks one-time-use guarantees or corrupts data. Don't propose horizontal scaling without a storage layer that provides atomic conditional writes across instances.

## Verification

- [ ] Tests show a second consume/reveal fails, and concurrent consumes give exactly one success.
- [ ] Tests show GET/preview steps don't change state.
- [ ] Grep your diff for `console.` / logger calls and check every argument against the logging rules.
