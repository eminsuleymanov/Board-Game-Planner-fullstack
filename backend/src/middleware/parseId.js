const HttpError = require('../utils/httpError');

// Validates the :id route parameter and exposes it as req.id (a positive integer).
module.exports = (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    return next(new HttpError(400, 'Invalid id: must be a positive integer'));
  }
  req.id = id;
  return next();
};
