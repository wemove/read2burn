---
name: security-audit
description: Full-project security audit of a Node.js application against an explicit threat model (not just the current diff) - covering input handling, auth, crypto, data lifecycle, headers, dependencies, containers and CI. Use when the user asks for a security audit, threat model review, pre-release security check, or "is this safe to deploy".
---

# Security audit (Node.js projects)

Run this only when explicitly asked. For reviewing only a pending diff, a diff-focused security
review is enough. This skill audits the **whole project**.

## 1. Build the threat model

Read `AGENTS.md`/`CLAUDE.md`, `SECURITY.md`, `README.md`, and any architecture or review docs
(so you don't re-report known findings as new). Then write down:

- **Assets:** what must stay confidential, intact or available (secrets, credentials, personal data, sessions, admin functions).
- **Trust boundaries:** browser ↔ server, server ↔ DB/disk, server ↔ third-party APIs, build ↔ registry/CI.
- **Attackers:** use the relevant rows as a starting point:

| Attacker | Capability | Typical question |
|---|---|---|
| Anonymous user | arbitrary HTTP requests | injection, auth bypass, IDOR, DoS, enumeration |
| Authenticated user | valid session | privilege escalation, accessing others' data |
| Network observer | sees traffic | TLS, cookies without `Secure`, tokens in URLs |
| DB/disk/backup thief | has data files | plaintext secrets, weak hashing, undeleted data |
| Log reader | stdout, proxy/APM logs | tokens, secrets, PII in logs |
| Online guesser | many requests | short IDs/tokens, missing rate limits |
| Bots / link scanners | follow GET links | state changes on GET |
| Concurrent client | racing requests | double-spend, read-once violations |
| Malicious content author | controls stored content | stored XSS against other users |
| Header forger | controls `Host` / `X-Forwarded-*` | link poisoning, IP spoofing |
| Supply chain | compromised package/CDN/action | blast radius, pinning, install scripts |

## 2. Trace each row through the code

Entry points, middleware order, request parsing, DB queries, templates and client JS, crypto,
scheduled jobs, migrations, `Dockerfile`, compose, CI workflows, and env config defaults.
Check against the project skills: `crypto-change`, `secret-lifecycle`, `http-hardening`,
`dependency-security`.

## 3. Run tools where available

`npm test`, `npm audit --omit=dev`, `npm outdated`. Run the app and check `curl -sI` headers.
Try a few malicious requests (array params, oversized bodies, forged `Host`, repeated or
concurrent requests).

## 4. Verify every finding

Confirm each finding with a concrete request, test, or code path before reporting it. Drop
speculative findings, or mark them clearly as unverified.

## Report format

For each finding: **title, severity (critical/high/medium/low/info), affected file:line, attacker + scenario, evidence, recommended fix, and whether it is already known/documented.**
Order by severity. End with a short "what is solid" section so fixes don't regress existing protections.
Do not fix anything during the audit unless the user asks. Offer to turn findings into test-first fixes (see `security-tests`).
