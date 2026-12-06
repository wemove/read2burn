---
name: security-tests
description: How to write security regression tests for Node.js web apps (preferably with node:test) - one-time use, races, tampering, input validation, size limits, XSS, headers, host-header handling, log leakage and env config. Use when adding a fix or feature that changes security behaviour, or when asked to add security test coverage.
---

# Writing security regression tests

Every security-relevant change ships with a test that **fails before the change and passes after**.
Use the project's existing test framework and helpers. In new projects, prefer `node:test` +
`node:assert/strict` over adding a framework.

## Approach

- **Test the observable property through HTTP** where possible: start the real app (in-process on port `0`, or as a child process) against a temporary data directory. Implementation-level tests break on refactors.
- Name tests after the property, not the implementation ("second reveal returns not-found", not "update sets consumed flag").
- Always clean up servers and temp files in `finally` / `after` hooks.
- Avoid port collisions in parallel runs: listen on port `0` and read the assigned port, or give each test file its own range.
- Make randomness deterministic where needed via dependency injection or a `--require` preload that stubs `crypto.randomBytes`. Keep the stub narrowly scoped, and add an assertion that it actually took effect.
- For pure crypto/validation units, test the functions directly, including **fixed test vectors**.

```js
const test = require('node:test');
const assert = require('node:assert/strict');

test('repeated id param is rejected without a 500', async (t) => {
  const server = await startTestServer();          // project helper: temp DB, random port
  t.after(() => server.close());
  const res = await fetch(`${server.url}/?id=a&id=b`);
  assert.ok(res.status >= 400 && res.status < 500);
  assert.doesNotMatch(await res.text(), /at .+\.js:\d+/); // no stack trace
});
```

## What to cover (checklist by property)

| Property | Test idea |
|---|---|
| One-time use | consume twice → second fails; N concurrent consumes → exactly one success |
| Safe GETs | GET the resource repeatedly, then the real action still succeeds |
| Uniform errors | unknown, used, expired and tampered items → identical status and body |
| Input types | repeated params, nested objects (`a[b]=c`), JSON operators (`{"$ne":null}`) → 4xx, never 500 or a stack trace |
| Size limits | max OK, max+1 → 413; oversized raw body → 413 |
| Format validation | wrong length / charset → 4xx before any DB or crypto work |
| Crypto | fixed vectors per format version decrypt; byte flips in ciphertext/tag throw |
| XSS | `<script>alert(1)</script>` and `"><img onerror=…>` are echoed escaped |
| Headers | `Cache-Control: no-store` on sensitive pages, CSP, `nosniff`, `Referrer-Policy`, no `X-Powered-By` |
| Host header | with a configured public URL, a forged `Host` / `X-Forwarded-Host` doesn't appear in generated links |
| Auth / access control | user A can't read or modify user B's resources; expired sessions are rejected |
| No leakage | captured stdout/stderr doesn't contain secrets, tokens or IDs after a full flow |
| Config | invalid security-relevant env values fail startup with a clear error |

## Rules

- Don't weaken, skip or delete an existing security test to make a change pass. If a test seems wrong, ask the user.
- Don't make tests depend on timing luck. For race tests, fire requests with `Promise.all` and assert on the aggregate outcome.
- Run the full suite before finishing.
