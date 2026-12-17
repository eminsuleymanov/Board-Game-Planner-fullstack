const express = require('express');
const { pool } = require('./db');
const authRouter = require('./routes/auth');
const gamesRouter = require('./routes/games');
const sessionsRouter = require('./routes/sessions');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(express.json());

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.get('/', (req, res) => {
  res.json({
    name: 'Board Game Night Planner API',
    version: '2.0.0',
    endpoints: [
      '/health',
      '/api/auth/signup',
      '/api/auth/login',
      '/api/auth/logout',
      '/api/auth/me',
      '/api/games',
      '/api/sessions',
      '/api/sessions/:id/rsvps',
      '/api/sessions/:id/rsvp',
    ],
  });
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', database: 'up' });
  } catch {
    res.status(503).json({ status: 'error', database: 'down' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/games', gamesRouter);
app.use('/api/sessions', sessionsRouter);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
