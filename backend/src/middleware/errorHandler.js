function notFoundHandler(req, res) {
  res.status(404).json({ message: 'API not found' });
}

function errorHandler(err, req, res, next) {
  const status = err.status || 500;
  const message = err.message || 'Internal server error';
  const details = err.details || null;

  if (process.env.NODE_ENV !== 'test') {
    console.error(err);
  }

  res.status(status).json({ message, details });
}

module.exports = { notFoundHandler, errorHandler };
