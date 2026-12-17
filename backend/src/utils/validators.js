// Hand-written request validators. Each returns { errors, value }.

const SESSION_STATUSES = ['planned', 'completed', 'cancelled'];
const RSVP_STATUSES = ['going', 'maybe', 'declined'];

function isInt(n) {
  return Number.isInteger(n);
}

function requiredString(body, field, max, errors, min = 1) {
  const v = body[field];
  if (typeof v !== 'string' || v.trim() === '') {
    errors.push(`${field} is required and must be a non-empty string`);
    return undefined;
  }
  const trimmed = v.trim();
  if (trimmed.length < min) {
    errors.push(`${field} must be at least ${min} characters`);
    return undefined;
  }
  if (trimmed.length > max) {
    errors.push(`${field} must be at most ${max} characters`);
    return undefined;
  }
  return trimmed;
}

function optionalString(body, field, max, errors) {
  const v = body[field];
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') {
    errors.push(`${field} must be a string`);
    return null;
  }
  if (v.trim().length > max) {
    errors.push(`${field} must be at most ${max} characters`);
    return null;
  }
  return v.trim() === '' ? null : v.trim();
}

function validateSignup(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};

  const username = requiredString(b, 'username', 50, errors, 2);
  const emailRaw = requiredString(b, 'email', 120, errors, 5);
  const email = emailRaw ? emailRaw.toLowerCase() : undefined;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.push('email must be a valid email address');
  }
  if (typeof b.password !== 'string' || b.password.length < 8) {
    errors.push('password is required and must be at least 8 characters');
  }

  return { errors, value: { username, email, password: b.password } };
}

function validateLogin(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};

  const emailRaw = requiredString(b, 'email', 120, errors, 3);
  const email = emailRaw ? emailRaw.toLowerCase() : undefined;
  if (typeof b.password !== 'string' || b.password === '') {
    errors.push('password is required');
  }

  return { errors, value: { email, password: b.password } };
}

function validateProfileUpdate(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};
  const username = requiredString(b, 'username', 50, errors, 2);
  return { errors, value: { username } };
}

function validateGame(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};

  const name = requiredString(b, 'name', 100, errors);
  const owner = optionalString(b, 'owner', 100, errors);

  if (!isInt(b.min_players) || b.min_players < 1) {
    errors.push('min_players is required and must be an integer >= 1');
  }
  if (!isInt(b.max_players) || b.max_players < 1) {
    errors.push('max_players is required and must be an integer >= 1');
  } else if (isInt(b.min_players) && b.max_players < b.min_players) {
    errors.push('max_players must be greater than or equal to min_players');
  }
  if (!isInt(b.play_time_minutes) || b.play_time_minutes < 1) {
    errors.push('play_time_minutes is required and must be an integer >= 1');
  }

  let complexity = 2;
  if (b.complexity !== undefined) {
    if (!isInt(b.complexity) || b.complexity < 1 || b.complexity > 5) {
      errors.push('complexity must be an integer between 1 and 5');
    } else {
      complexity = b.complexity;
    }
  }

  let isPublic = true;
  if (b.is_public !== undefined) {
    if (typeof b.is_public !== 'boolean') {
      errors.push('is_public must be a boolean');
    } else {
      isPublic = b.is_public;
    }
  }

  return {
    errors,
    value: {
      name,
      min_players: b.min_players,
      max_players: b.max_players,
      play_time_minutes: b.play_time_minutes,
      complexity,
      owner,
      is_public: isPublic,
    },
  };
}

function validateSession(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};

  const title = requiredString(b, 'title', 150, errors);
  const location = requiredString(b, 'location', 150, errors);
  const host = optionalString(b, 'host', 100, errors);
  const notes = optionalString(b, 'notes', 5000, errors);

  if (!isInt(b.game_id) || b.game_id < 1) {
    errors.push('game_id is required and must be a positive integer');
  }

  let scheduledAt;
  if (typeof b.scheduled_at !== 'string' || Number.isNaN(Date.parse(b.scheduled_at))) {
    errors.push('scheduled_at is required and must be a valid ISO 8601 date-time');
  } else {
    scheduledAt = new Date(b.scheduled_at).toISOString();
  }

  let maxAttendees = null;
  if (b.max_attendees !== undefined && b.max_attendees !== null) {
    if (!isInt(b.max_attendees) || b.max_attendees < 1) {
      errors.push('max_attendees must be an integer >= 1');
    } else {
      maxAttendees = b.max_attendees;
    }
  }

  let status = 'planned';
  if (b.status !== undefined) {
    if (!SESSION_STATUSES.includes(b.status)) {
      errors.push(`status must be one of: ${SESSION_STATUSES.join(', ')}`);
    } else {
      status = b.status;
    }
  }

  return {
    errors,
    value: {
      title,
      game_id: b.game_id,
      scheduled_at: scheduledAt,
      location,
      host,
      max_attendees: maxAttendees,
      status,
      notes,
    },
  };
}

function validateRsvp(body) {
  const errors = [];
  const b = body && typeof body === 'object' ? body : {};
  const status = b.status || 'going';
  if (!RSVP_STATUSES.includes(status)) {
    errors.push(`status must be one of: ${RSVP_STATUSES.join(', ')}`);
  }
  return { errors, value: { status } };
}

function parsePagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const rawLimit = Number.parseInt(query.limit, 10) || 12;
  const limit = Math.min(Math.max(1, rawLimit), 50);
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

module.exports = {
  validateSignup,
  validateLogin,
  validateProfileUpdate,
  validateGame,
  validateSession,
  validateRsvp,
  parsePagination,
  SESSION_STATUSES,
  RSVP_STATUSES,
};
