const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');


const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 5432,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// The database container may need a few seconds after "healthy" to accept our
// connection, so we retry instead of crashing on the first failure.
async function waitForDb(retries = 20, delayMs = 2000) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      await pool.query('SELECT 1');
      console.log('Database connection established');
      return;
    } catch (err) {
      console.log(`Waiting for database (${attempt}/${retries}): ${err.message}`);
      await sleep(delayMs);
    }
  }
  throw new Error('Could not connect to the database');
}

async function initSchema() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Database schema is ready');
}

module.exports = { pool, waitForDb, initSchema };
