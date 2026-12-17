const app = require('./app');
const { waitForDb, initSchema } = require('./db');

const PORT = Number(process.env.PORT) || 3000;

async function start() {
  await waitForDb();
  await initSchema();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Board Game Night Planner API listening on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});
