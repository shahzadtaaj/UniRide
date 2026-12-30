const mongoose = require('mongoose');
const multer = require('multer');
const env = require('../config/env');

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let message = err.message || 'Something went wrong';

  if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    message = Object.values(err.errors).map((e) => e.message).join(', ');
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid ${err.path}`;
  } else if (err.code === 11000) {
    status = 409;
    message = `${Object.keys(err.keyPattern || {}).join(', ') || 'Value'} already exists`;
  } else if (err instanceof multer.MulterError) {
    status = 400;
  }

  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && env.isProd ? 'Internal server error' : message, details: err.details });
}

module.exports = { notFoundHandler, errorHandler };
