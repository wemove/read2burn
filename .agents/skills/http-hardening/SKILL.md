---
name: http-hardening
description: Secure-by-default checklist for Node.js web apps (Express and similar) - routes, request parsing, input validation, templates/XSS, client-side JS, security headers/CSP, caching, CSRF, rate limiting, proxy trust, URL building and environment config. Use when adding or changing routes, middleware, views, public JS/CSS, headers, or configuration.
---

# HTTP, input and template hardening

Check the project's `AGENTS.md`/`CLAUDE.md` for project-specific decisions (e.g. a deliberately
deferred CSRF design) before changing anything here.

## Input handling

- **Type-check every input.** `req.query` and urlencoded bodies produce **arrays** for repeated params (`?id=a&id=b`), and nested objects with `extended: true` / `qs`. Check `typeof x === 'string'` before `.length`, `.match`, `Buffer.from`, or DB queries.
- **Block operator injection.** Never pass request objects straight into DB queries (`{ key: req.body.key }` with `key = {"$ne": null}` matches everything in Mongo-style stores).
- **Prefer allow-lists.** Validate with exact patterns and lengths (`/^[A-Za-z0-9]{8}$/`), and reject malformed input with a 4xx instead of falling back to defaults.
- **Validate early.** Return 4xx before any DB, crypto or filesystem work.
- **Limit sizes.** Set an explicit body-parser `limit`, and add semantic limits (max chars, max items) in the handler. Return 413 for oversized input.
- Keep parsers minimal: only enable `express.json()`, multipart or `cors` where an endpoint needs them, because each one widens what can be sent to the app.
- Guard against prototype pollution: don't merge request data into objects with `Object.assign`/deep-merge; use `Object.create(null)` or `Map` for user-keyed data.
- Never build file paths, shell commands, regexes or redirects from raw input. Use `path.resolve` plus a root check, `execFile` with an argument array, escaped regexes, and allow-listed redirect targets.

## Responses

- Use generic error bodies. Never send stack traces, `err.message`, or framework version info to clients (`app.disable('x-powered-by')`, `NODE_ENV=production`).
- Don't leak existence through different status codes, messages or timing when existence is sensitive (accounts, tokens, private resources).
- Responses with sensitive content (secrets, tokens, personal data) send **`Cache-Control: no-store`**.
- Side-effecting actions use POST/PUT/DELETE, never GET. Link previewers, mail scanners and prefetchers follow GETs.

## Security headers

Set these by hand or with `helmet` (if the user agrees to the dependency):

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self';
                         form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer            # or strict-origin-when-cross-origin if referrers are needed
X-Frame-Options: DENY
Strict-Transport-Security: max-age=…    # only when served over HTTPS; make it configurable
Cross-Origin-Opener-Policy: same-origin
```

A strict CSP requires: no inline `<script>`/`onclick=`/`style=`, self-hosted third-party scripts, and server data passed via `data-*` attributes. Don't use `'unsafe-inline'` or `'unsafe-eval'` as a shortcut without the user agreeing.

## Templates and client-side JS

- Use the template engine's **escaping output** (EJS `<%= %>`, Handlebars `{{ }}`, Pug `#{}`). Raw output (`<%- %>`, `{{{ }}}`, `!{}`) is forbidden for request-, DB- or user-derived values.
- HTML escaping does not protect JS, CSS or URL contexts. In `<script>` use `JSON.stringify` with `<` escaped. In `href`/`src` allow only same-origin or validated `http(s)` URLs (no `javascript:`).
- In client JS prefer `textContent` over `innerHTML`/`insertAdjacentHTML`/jQuery `.html()`.
- Keep the template engine up to date; several have had template-injection CVEs. Never render user input as a template.

## Sessions, cookies and CSRF

- Cookies: `HttpOnly`, `Secure` (behind HTTPS), `SameSite=Lax` or `Strict`, minimal `Path`/`Domain`.
- State-changing endpoints with cookie auth need CSRF protection (SameSite cookies plus a token or `Origin`/`Sec-Fetch-Site` checks).
- Regenerate session IDs on login and privilege change.

## Proxy, host and URL building

- `trust proxy = true` trusts `X-Forwarded-*` from **any** client. Configure it as a hop count or proxy subnet. Otherwise `req.ip`, `req.protocol` and `req.hostname` can be spoofed.
- Don't build absolute URLs (emails, share links, redirects) from the `Host` header. Use a configured, validated public base URL (absolute, http/https, no query/fragment).
- Validate all environment config at startup and fail fast with a clear error. Don't silently fall back to insecure defaults.

## Abuse resistance

- Rate-limit endpoints that verify guessable values (logins, tokens, short IDs) and expensive endpoints. Key on IP only after proxy trust is correct.
- Bound the cost per request: no unbounded loops, retries, regexes prone to ReDoS, or allocation driven by user input.
- Set server timeouts (`server.headersTimeout`, `requestTimeout`) appropriate to the app.

## Verification

- [ ] Tests cover each new validation branch, including array/object inputs (see `security-tests`).
- [ ] `curl -sI http://localhost:<port>/` shows the expected headers.
- [ ] Load the page with the browser devtools console open: no CSP violations, and the UI still works.
