// Lets route handlers be async functions without try/catch boilerplate:
// any rejected promise is forwarded to the Express error handler.
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
