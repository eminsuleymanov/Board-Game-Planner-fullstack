const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const HttpError = require('../utils/httpError');
const { requireAuth, getJwtSecret } = require('../middleware/auth');
const { validateSignup, validateLogin, validateProfileUpdate } = require('../utils/validators');

const router = express.Router();
const UNIQUE_VIOLATION = '23505';

function signToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, email: user.email, role: user.role },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

// POST /api/auth/signup
router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const { errors, value } = validateSignup(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const passwordHash = await bcrypt.hash(value.password, 10);
    try {
      const { rows } = await pool.query(
        `INSERT INTO users (username, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id, username, email, role, created_at`,
        [value.username, value.email, passwordHash]
      );
      const user = rows[0];
      res.status(201).json({ token: signToken(user), user });
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) {
        throw new HttpError(409, 'A user with that email or username already exists');
      }
      throw err;
    }
  })
);

// POST /api/auth/login
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { errors, value } = validateLogin(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    const { rows } = await pool.query(
      'SELECT id, username, email, role, password_hash, created_at FROM users WHERE email = $1',
      [value.email]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(value.password, user.password_hash))) {
      throw new HttpError(401, 'Invalid email or password');
    }

    delete user.password_hash;
    res.status(200).json({ token: signToken(user), user });
  })
);

// POST /api/auth/logout
router.post('/logout', requireAuth, (_req, res) => {
  res.status(200).json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { rows } = await pool.query(
      'SELECT id, username, email, role, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!rows[0]) throw new HttpError(404, 'User not found');
    res.status(200).json({ user: rows[0] });
  })
);

// PATCH /api/auth/me
router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { errors, value } = validateProfileUpdate(req.body);
    if (errors.length) throw new HttpError(400, 'Validation failed', errors);

    try {
      const { rows } = await pool.query(
        `UPDATE users
            SET username = $1, updated_at = NOW()
          WHERE id = $2
          RETURNING id, username, email, role, created_at`,
        [value.username, req.user.id]
      );
      if (!rows[0]) throw new HttpError(404, 'User not found');
      res.status(200).json({ token: signToken(rows[0]), user: rows[0] });
    } catch (err) {
      if (err.code === UNIQUE_VIOLATION) {
        throw new HttpError(409, 'That username is already taken');
      }
      throw err;
    }
  })
);

module.exports = router;
