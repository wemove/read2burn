---
name: crypto-change
description: Best-practice rules and checklist for any change touching encryption, hashing, key derivation, token/ID generation, randomness, signatures, or stored ciphertext formats in a Node.js project. Use before editing cryptographic code or anything that generates secrets.
---

# Changing cryptographic code (Node.js)

Crypto bugs are silent: tests stay green while data becomes readable or old data stops decrypting.
Read this whole file before editing. Check the project's `AGENTS.md`/`CLAUDE.md`/`SECURITY.md`
for project-specific formats and invariants first. Those take precedence.

## Hard rules

1. **Use `node:crypto` (or Web Crypto) only.** Don't implement primitives yourself, and discuss any new crypto dependency with the user first.
2. **Randomness:** only `crypto.randomBytes`, `crypto.randomInt`, `crypto.randomUUID`, or `crypto.getRandomValues`. Never `Math.random`, `Date.now()`-based IDs, or seeded PRNGs for anything security-relevant (tokens, IDs that act as capabilities, keys, IVs, salts).
3. **Avoid modulo bias** when mapping random bytes to an alphabet. Use `crypto.randomInt` or rejection sampling, not `byte % alphabet.length`.
4. **Authenticated encryption only.** New code uses AES-256-GCM or ChaCha20-Poly1305. Don't add CBC/CTR/ECB encryption paths. Keep legacy unauthenticated modes decrypt-only, and only for migration.
5. **Never reuse a (key, nonce) pair.** With GCM use a fresh random 12-byte IV per message. Use a fresh salt per derived key.
6. **AEAD tags:** set and length-check the auth tag *before* `decipher.final()`. Never truncate tags. Never catch an auth failure and return partial plaintext.
7. **Key derivation:** passwords go through `scrypt`, `argon2` or PBKDF2 with a per-item salt and documented cost parameters. High-entropy random keys can use HKDF. Never use a bare hash (`sha256(password)`) as a key or password hash.
8. **Constant-time comparison** of tokens, MACs and password hashes: `crypto.timingSafeEqual` on equal-length buffers, never `==`/`===`.
9. **Secrets don't leave memory except as ciphertext.** No logging, caching, error messages or telemetry containing plaintext, keys, IVs/salts tied to a key, or tokens.
10. **Validate inputs before crypto work.** Check type (`typeof x === 'string'`; HTTP params can be arrays or objects), charset, and exact expected length before `Buffer.from`, decoding, or lookups. Reject unknown formats instead of falling back to a default.

## Versioned formats

Stored ciphertext, token formats and URL-embedded key material are a **wire format**. Treat them as frozen:

- Never change cipher, KDF parameters, encoding or layout of an existing version. Add a **new version** with an unambiguous marker (prefix, version byte, or distinct length), and keep old versions decrypt-capable for as long as old data or links can exist.
- Dispatch on the version marker explicitly, and test that each marker routes to the right implementation.
- Document new versions in `CHANGELOG.md` and the security docs.

## Refactoring crypto code

- Move code **verbatim** in its own commit, and make behaviour changes in later commits.
- Search tests and helpers for file-path-dependent hooks (stack-frame filters, module mocks, `require` paths) that silently stop applying when the file moves.

## Verification checklist

- [ ] Round-trip: encrypt → decrypt returns the plaintext (include empty, unicode and max-length input).
- [ ] Tamper tests: flipped ciphertext byte, flipped tag byte, truncated tag and malformed payload all throw.
- [ ] **Fixed test vectors** (hard-coded key/IV/ciphertext) for every supported format version. A round-trip test alone cannot detect a format change.
- [ ] Input validation rejects wrong lengths, wrong charset, empty strings and non-string values.
- [ ] `grep -rn "Math.random" --include=*.js` shows no security-relevant uses.
- [ ] The full test suite passes.
