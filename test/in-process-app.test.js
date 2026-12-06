const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { start } = require('../app');
const { loadConfig } = require('../lib/config');
const { createLogger } = require('../lib/logger');
const { request } = require('./helpers/test-server');

test('start() serves the app in-process on an ephemeral port and close() shuts it down', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'read2burn-inproc-'));
  const config = {
    ...loadConfig({ PORT: '0', READ2BURN_DB_FILE: path.join(dir, 'read2burn.db') }),
    // Keep the test away from the repository's own ./data directory.
    legacyDataDir: path.join(dir, 'legacy')
  };
  const handle = await start(config, { logger: createLogger({ silent: true }) });

  try {
    const created = await request({
      port: handle.port,
      method: 'POST',
      pathname: '/',
      form: { secret: 'in-process-http' }
    });
    assert.equal(created.statusCode, 200);
    const idMatch = created.body.match(/[?&]id=([A-Za-z0-9]+)/);
    assert.ok(idMatch, 'share link should be rendered');

    const revealed = await request({
      port: handle.port,
      method: 'POST',
      pathname: '/',
      form: { id: idMatch[1], show: 'true' }
    });
    assert.match(revealed.body, /in-process-http/);

    // Migration state must be in the data dir, never in the working directory.
    assert.equal(await fs.access(path.join(dir, 'umzug.json')).then(() => true, () => false), true);
  } finally {
    await handle.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});
