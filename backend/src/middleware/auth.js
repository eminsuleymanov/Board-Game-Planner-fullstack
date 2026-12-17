const jwt = require('jsonwebtoken');
const HttpError = require('../utils/httpError');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function requireAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) {
    return next(new HttpError(401, 'Authentication required. Please log in.'));
  }
  try {
    req.user = jwt.verify(token, getJwtSecret());
    return next();
  } catch {
    return next(new HttpError(401, 'Invalid or expired authentication token.'));
  }
}

function optionalAuth(req, _res, next) {
  const token = extractToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  try {
    req.user = jwt.verify(token, getJwtSecret());
  } catch {
    req.user = null;
  }
  return next();
}

module.exports = { requireAuth, optionalAuth, getJwtSecret };
