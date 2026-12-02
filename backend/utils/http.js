/* ============================================================
   utils/http.js — Shared Input Validation & Error Helpers
   ============================================================ */
const mongoose = require('mongoose');

function isValidObjectId(id) {
  return typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);
}

function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function optionalString(val, maxLen = 500) {
  if (val === undefined || val === null) return '';
  if (typeof val !== 'string') return null;
  return val.trim().slice(0, maxLen);
}

function handleRouteError(res, label, err) {
  if (err && err.statusCode) {
    return res.status(err.statusCode).json({ message: err.message });
  }
  if (err && (err.name === 'ValidationError' || err.name === 'CastError')) {
    return res.status(400).json({ message: err.message });
  }
  console.error(`${label}:`, err);
  return res.status(500).json({ message: 'Internal server error' });
}

module.exports = {
  isValidObjectId,
  isNonEmptyString,
  optionalString,
  handleRouteError,
};
