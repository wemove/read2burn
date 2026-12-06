---
name: dependency-security
description: Supply-chain best practices for Node.js projects - adding, upgrading or removing npm dependencies, lockfiles, Dockerfiles/base images, docker-compose, and CI workflows (GitHub Actions). Use before touching package.json, package-lock.json, Dockerfile, compose files, or .github/workflows/.
---

# Dependencies, container and CI supply chain

Every dependency runs with full access to the process, its secrets and its data. Keep the tree
small and the build reproducible.

## Adding a dependency

1. First ask: can `node:` built-ins or the existing framework do it? Examples: `fetch` instead of `axios`/`node-fetch`, `fs.rm({recursive:true})` instead of `rimraf`, `fs.rename` instead of `mv`, native Promises instead of `bluebird`, `express.json`/`express.urlencoded` instead of `body-parser`, `node:test` instead of a test framework, `crypto.randomUUID` instead of `uuid`.
2. If a package is really needed, check it and report to the user: maintainer activity / last release, weekly downloads, transitive dependency count (`npm view <pkg> dependencies`), **install scripts** (`npm view <pkg> scripts`), license compatibility, and known advisories.
3. Watch for typosquats and recently transferred packages. Verify the exact name and repository link.
4. Use a version range consistent with the existing `package.json`, and commit the lockfile in the same commit.
5. Don't add packages that phone home, fetch code at runtime, or ship prebuilt/minified code you then serve without review.
6. Prefer vendoring or bundling frontend libraries over loading them from third-party CDNs. If you must use a CDN, use Subresource Integrity (`integrity=` + `crossorigin`).

## Upgrading / auditing

```bash
npm audit --omit=dev           # runtime vulns only
npm outdated
npm ci && npm test             # always verify from the lockfile
```

- Read changelogs for major upgrades of the web framework, template engine, DB driver and auth/crypto libraries. These often change security-relevant defaults.
- Don't run `npm audit fix --force` blindly. It can jump majors.
- Remove unused dependencies (`npx depcheck` is a starting point; verify by hand). Do it in separate, test-verified commits.
- Consider `npm ci --ignore-scripts` in CI where install scripts aren't needed.

## Docker

- Multi-stage build. The final stage contains only runtime files and production deps (`npm ci --omit=dev`; `--only=production` is deprecated).
- Run as a non-root user (`USER node`) and keep writable paths limited to declared volumes.
- Pin the base image to at least a major version (`node:24-alpine`), or to a digest for full reproducibility. Weigh digest pinning against automatic security rebuilds and tell the user the trade-off.
- Maintain a `.dockerignore` that excludes `.git`, `node_modules`, data directories, tests, `.env*`, and local config, so `COPY . .` can't leak them into the image.
- Never bake secrets into images (`ARG`/`ENV` values end up in layer history). Pass them at runtime or use build secrets.
- In compose files, bind ports to `127.0.0.1` when a reverse proxy fronts the service.
- A `HEALTHCHECK` must not touch sensitive data. Use a dedicated health endpoint.

## GitHub Actions

- Set minimal `permissions:` at workflow level (e.g. `contents: read`) and widen per job only where needed.
- Pin third-party actions by commit SHA in workflows that handle secrets. Major tags are acceptable for first-party `actions/*` if the user prefers. Offer the option, don't force it.
- Never use `pull_request_target` with a checkout of PR code. Don't expose secrets to workflows triggered by forks.
- Never echo secrets. Avoid interpolating untrusted `${{ github.event.* }}` values directly into `run:` scripts; pass them via `env:` instead.
- Gate publish/deploy steps on `github.event_name != 'pull_request'` and on tests passing (`npm ci && npm test`).

## Verification

- [ ] `npm ci && npm test` passes from a clean `node_modules`.
- [ ] `npm audit --omit=dev` shows no new high/critical issues.
- [ ] `git diff package-lock.json` contains only the expected packages.
