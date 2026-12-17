const express = require('express');
const { pool } = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const parseId = require('../middleware/parseId');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { validateSession, validateRsvp, parsePagination, SESSION_STATUSES } = require('../utils/validators');

const router = express.Router();
const FOREIGN_KEY_VIOLATION = '23503';

const SORT_COLUMNS = {
  scheduled_at: 's.scheduled_at',
  title: 's.title',
  created_at: 's.created_at',
};

function selectWithGame(userIdParamIdx = null) {
  const myRsvpExpr = userIdParamIdx
    ? `(SELECT r.status FROM session_rsvps r WHERE r.session_id = s.id AND r.user_id = $${userIdParamIdx})`
    : 'NULL::varchar';

  return `
    SELECT s.id, s.title, s.game_id, g.name AS game_name, s.host_id, s.scheduled_at,
           s.location, s.host, s.max_attendees, s.status, s.notes,
           s.created_at, s.updated_at,
           (SELECT COUNT(*)::int FROM session_rsvps r WHERE r.session_id = s.id AND r.status = 'going') AS rsvp_count,
           ${myRsvpExpr} AS my_rsvp
      FROM sessions s
      JOIN games g ON g.id = s.game_id`;
}

async function findSession(id, userId = null) {
  if (userId) {
    const { rows } = await pool.query(`${selectWithGame(2)} WHERE s.id = $1`, [id, userId]);
    return rows[0];
  }
  const { rows } = await pool.query(`${selectWithGame(null)} WHERE s.id = $1`, [id]);
  return rows[0];
}

// LIST  GET /api/sessions?search=&status=&game_id=&host=&mine=&sort=&order=&page=&limit=
router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const conditions = [];
    const params = [];

    if (req.user && req.query.mine === 'true') {
      params.push(req.user.id);
      conditions.push(`s.host_id = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${req.query.search.trim()}%`);
      conditions.push(`(s.title ILIKE $${params.length} OR s.location ILIKE $${params.length})`);
    }
    if (req.query.status) {
      if (!SESSION_STATUSES.includes(req.query.status)) {
        throw new HttpError(400, `status filter must be one of: ${SESSION_STATUSES.join(', ')}`);
      }
      params.push(req.query.status);
      conditions.push(`s.status = $${params.length}`);
    }
    if (req.query.game_id !== undefined && req.query.game_id !== '') {
      const gameId = Number(req.query.game_id);
      if (!Number.isInteger(gameId) || gameId < 1) {
        throw new HttpError(400, 'game_id filter must be a positive integer');
      }
      params.push(gameId);
      conditions.push(`s.game_id = $${params.length}`);
    }
    if (req.query.host) {
      params.push(`%${req.query.host.trim()}%`);
      conditions.push(`s.host ILIKE $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM sessions s ${where}`,
      params
    );
    const total = countResult.rows[0].total;

    const sortCol = SORT_COLUMNS[req.query.sort] || 's.scheduled_at';
    const order = String(req.query.order).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    const { page, limit, offset } = parsePagination(req.query);

    const queryParams = [...params];
    let userParamIdx = null;
    if (req.user) {
      queryParams.push(req.user.id);
      userParamIdx = queryParams.length;
    }
    queryParams.push(limit, offset);

    const { rows } = await pool.query(
      `${selectWithGame(userParamIdx)} ${where}
       ORDER BY ${sortCol} ${order}, s.id ASC
       LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`,
      queryParams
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

// GET BY ID  GET /api/sessions/:id
router.get(
  '/:id',
  optionalAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const session = await findSession(req.id, req.user?.id || null);
    if (!session) throw new HttpError(404, `Session ${req.id} not found`);
    res.status(200).json(session);
  })
);

// CREATE  POST /api/sessions (protected)
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateSession(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const hostName = value.host || req.user.username;
    let id;
    try {
      const { rows } = await pool.query(
        `INSERT INTO sessions (title, game_id, host_id, scheduled_at, location, host, max_attendees, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [value.title, value.game_id, req.user.id, value.scheduled_at, value.location, hostName, value.max_attendees, value.status, value.notes]
      );
      id = rows[0].id;
    } catch (err) {
      if (err.code === FOREIGN_KEY_VIOLATION) {
        throw new HttpError(400, `game_id ${value.game_id} does not exist`);
      }
      throw err;
    }
    res.status(201).json(await findSession(id, req.user.id));
  })
);

// UPDATE  PUT /api/sessions/:id (protected + ownership)
router.put(
  '/:id',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateSession(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const existing = await pool.query('SELECT host_id, host FROM sessions WHERE id = $1', [req.id]);
    if (!existing.rows[0]) throw new HttpError(404, `Session ${req.id} not found`);
    if (existing.rows[0].host_id !== req.user.id && req.user.role !== 'admin') {
      throw new HttpError(403, 'You can only edit sessions that you host');
    }

    const hostName = value.host || existing.rows[0].host || req.user.username;
    try {
      await pool.query(
        `UPDATE sessions
            SET title = $1, game_id = $2, scheduled_at = $3, location = $4, host = $5,
                max_attendees = $6, status = $7, notes = $8, updated_at = NOW()
          WHERE id = $9`,
        [value.title, value.game_id, value.scheduled_at, value.location, hostName, value.max_attendees, value.status, value.notes, req.id]
      );
    } catch (err) {
      if (err.code === FOREIGN_KEY_VIOLATION) {
        throw new HttpError(400, `game_id ${value.game_id} does not exist`);
      }
      throw err;
    }
    res.status(200).json(await findSession(req.id, req.user.id));
  })
);

// DELETE  DELETE /api/sessions/:id (protected + ownership)
router.delete(
  '/:id',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const existing = await pool.query('SELECT host_id FROM sessions WHERE id = $1', [req.id]);
    if (!existing.rows[0]) throw new HttpError(404, `Session ${req.id} not found`);
    if (existing.rows[0].host_id !== req.user.id && req.user.role !== 'admin') {
      throw new HttpError(403, 'You can only delete sessions that you host');
    }

    await pool.query('DELETE FROM sessions WHERE id = $1', [req.id]);
    res.status(204).send();
  })
);

// GET /api/sessions/:id/rsvps  (list attendees)
router.get(
  '/:id/rsvps',
  optionalAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const check = await pool.query('SELECT id FROM sessions WHERE id = $1', [req.id]);
    if (!check.rows[0]) throw new HttpError(404, `Session ${req.id} not found`);

    const { rows } = await pool.query(
      `SELECT r.id, r.user_id, u.username, r.status, r.updated_at
         FROM session_rsvps r
         JOIN users u ON u.id = r.user_id
        WHERE r.session_id = $1
        ORDER BY r.updated_at DESC`,
      [req.id]
    );
    res.status(200).json(rows);
  })
);

// POST /api/sessions/:id/rsvp  (protected: create/update current user's RSVP)
router.post(
  '/:id/rsvp',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateRsvp(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const sessionRes = await pool.query(
      'SELECT id, max_attendees, status FROM sessions WHERE id = $1',
      [req.id]
    );
    const session = sessionRes.rows[0];
    if (!session) throw new HttpError(404, `Session ${req.id} not found`);
    if (session.status !== 'planned') {
      throw new HttpError(409, `Cannot RSVP to a ${session.status} session`);
    }

    if (value.status === 'going' && session.max_attendees) {
      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS going_count
           FROM session_rsvps
          WHERE session_id = $1 AND status = 'going' AND user_id <> $2`,
        [req.id, req.user.id]
      );
      if (countRes.rows[0].going_count >= session.max_attendees) {
        throw new HttpError(409, 'This session is already at full capacity');
      }
    }

    const { rows } = await pool.query(
      `INSERT INTO session_rsvps (session_id, user_id, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (session_id, user_id)
       DO UPDATE SET status = EXCLUDED.status, updated_at = NOW()
       RETURNING id, session_id, user_id, status, updated_at`,
      [req.id, req.user.id, value.status]
    );

    res.status(200).json(rows[0]);
  })
);

// DELETE /api/sessions/:id/rsvp  (protected: remove current user's RSVP)
router.delete(
  '/:id/rsvp',
  requireAuth,
  parseId,
  asyncHandler(async (req, res) => {
    const result = await pool.query(
      'DELETE FROM session_rsvps WHERE session_id = $1 AND user_id = $2',
      [req.id, req.user.id]
    );
    if (result.rowCount === 0) throw new HttpError(404, 'RSVP not found for this session');
    res.status(204).send();
  })
);

module.exports = router;
