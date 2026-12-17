const express = require('express');
const { pool } = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const parseId = require('../middleware/parseId');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { validateGame, parsePagination } = require('../utils/validators');

const router = express.Router();

const COLUMNS = `
  id, name, min_players, max_players, play_time_minutes,
  complexity, owner, is_public, created_by, created_at, updated_at
`;

const SORT_COLUMNS = {
  id: 'id',
  name: 'name',
  complexity: 'complexity',
  play_time_minutes: 'play_time_minutes',
  created_at: 'created_at',
};

const UNIQUE_VIOLATION = '23505';
const FOREIGN_KEY_VIOLATION = '23503';

// LIST  GET /api/games?search=&players=&owner=&complexity=&mine=&sort=&order=&page=&limit=
router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    // Visibility rule: guests see only public games; authenticated users also see their own private games
    if (req.user) {
      if (req.query.mine === 'true') {
        params.push(req.user.id);
        conditions.push(`created_by = $${params.length}`);
      } else {
        params.push(req.user.id);
        conditions.push(`(is_public = TRUE OR created_by = $${params.length})`);
      }
    } else {
      conditions.push('is_public = TRUE');
    }

    if (req.query.search) {
      params.push(`%${req.query.search.trim()}%`);
      conditions.push(`name ILIKE $${params.length}`);
    }
    if (req.query.owner) {
      params.push(`%${req.query.owner.trim()}%`);
      conditions.push(`owner ILIKE $${params.length}`);
    }
    if (req.query.players !== undefined && req.query.players !== '') {
      const players = Number(req.query.players);
      if (!Number.isInteger(players) || players < 1) {
        throw new HttpError(400, 'players filter must be a positive integer');
      }
      params.push(players);
      conditions.push(`min_players <= $${params.length} AND max_players >= $${params.length}`);
    }
    if (req.query.complexity !== undefined && req.query.complexity !== '') {
      const complexity = Number(req.query.complexity);
      if (!Number.isInteger(complexity) || complexity < 1 || complexity > 5) {
        throw new HttpError(400, 'complexity filter must be an integer between 1 and 5');
      }
      params.push(complexity);
      conditions.push(`complexity = $${params.length}`);
    }

    const sortKey = SORT_COLUMNS[req.query.sort] || 'id';
    const order = String(req.query.order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const { page, limit, offset } = parsePagination(req.query);

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countResult = await pool.query(`SELECT COUNT(*)::int AS total FROM games ${where}`, params);
    const total = countResult.rows[0].total;

    const dataParams = [...params, limit, offset];
    const { rows } = await pool.query(
      `SELECT ${COLUMNS} FROM games ${where}
       ORDER BY ${sortKey} ${order}, id ASC
       LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
      dataParams
    );

    res.status(200).json({
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  })
);

// GET BY ID  GET /api/games/:id
router.get(
  '/:id',
  optionalAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(`SELECT ${COLUMNS} FROM games WHERE id = $1`, [req.id]);
    const game = rows[0];
    if (!game) throw new HttpError(404, `Game ${req.id} not found`);

    if (!game.is_public && (!req.user || (game.created_by !== req.user.id && req.user.role !== 'admin'))) {
      throw new HttpError(403, 'You do not have permission to view this private game');
    }

    res.status(200).json(game);
  })
);

// CREATE  POST /api/games (protected)
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateGame(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const ownerName = value.owner || req.user.username;
    try {
      const { rows } = await pool.query(
        `INSERT INTO games (name, min_players, max_players, play_time_minutes, complexity, owner, is_public, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING ${COLUMNS}`,
        [value.name, value.min_players, value.max_players, value.play_time_minutes, value.complexity, ownerName, value.is_public, req.user.id]
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) {
        throw new HttpError(409, `A game named "${value.name}" already exists`);
      }
      throw err;
    }
  })
);

// UPDATE  PUT /api/games/:id (protected + ownership)
router.put(
  '/:id',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateGame(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const existing = await pool.query('SELECT created_by FROM games WHERE id = $1', [req.id]);
    if (!existing.rows[0]) throw new HttpError(404, `Game ${req.id} not found`);
    if (existing.rows[0].created_by !== req.user.id && req.user.role !== 'admin') {
      throw new HttpError(403, 'You can only edit games that you added');
    }

    const ownerName = value.owner || req.user.username;
    try {
      const { rows } = await pool.query(
        `UPDATE games
            SET name = $1, min_players = $2, max_players = $3, play_time_minutes = $4,
                complexity = $5, owner = $6, is_public = $7, updated_at = NOW()
          WHERE id = $8
          RETURNING ${COLUMNS}`,
        [value.name, value.min_players, value.max_players, value.play_time_minutes, value.complexity, ownerName, value.is_public, req.id]
      );
      res.status(200).json(rows[0]);
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) {
        throw new HttpError(409, `A game named "${value.name}" already exists`);
      }
      throw err;
    }
  })
);

// DELETE  DELETE /api/games/:id (protected + ownership)
router.delete(
  '/:id',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const existing = await pool.query('SELECT created_by FROM games WHERE id = $1', [req.id]);
    if (!existing.rows[0]) throw new HttpError(404, `Game ${req.id} not found`);
    if (existing.rows[0].created_by !== req.user.id && req.user.role !== 'admin') {
      throw new HttpError(403, 'You can only delete games that you added');
    }

    try {
      await pool.query('DELETE FROM games WHERE id = $1', [req.id]);
      res.status(204).send();
    } catch (err) {
      if (err.code === FOREIGN_KEY_VIOLATION) {
        throw new HttpError(409, `Game ${req.id} is used by existing sessions; delete those sessions first`);
      }
      throw err;
    }
  })
);

module.exports = router;
