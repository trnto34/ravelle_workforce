import { application, configuration } from './app.mjs';
import { bootstrap } from './accounts.mjs';
import { openStore } from './storage.mjs';
async function main() {
  const cfg = configuration(process.env);
  if (process.argv[2] === 'bootstrap-owner') {
    const store = await openStore(cfg.database);
    try {
      await bootstrap(store.raw, cfg.owner);
      console.info('Owner setup message queued.');
    } finally {
      await store.close();
    }
    return;
  }
  const app = await application(cfg);
  app.server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () =>
    console.info('RAVELLE HTTP service listening'),
  );
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    await app.close();
  }
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
main().catch((error) => {
  console.error(
    'RAVELLE startup failed.',
    error.code ||
      'Check configuration, owner setup, migrations and database connectivity.',
  );
  process.exitCode = 1;
});
