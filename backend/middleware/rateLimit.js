/* ============================================================
   middleware/rateLimit.js — Express Rate Limiting Middleware
   ============================================================ */
const rateLimit = require('express-rate-limit');

function positiveInt(raw, fallback) {
  const n = parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function createRateLimiter({ windowMs, limit, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message },
  });
}

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: positiveInt(process.env.AUTH_RATE_LIMIT_MAX, 20),
  message: 'Too many login attempts from this IP, please try again later.',
});

const registerLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: positiveInt(process.env.AUTH_RATE_LIMIT_MAX, 15),
  message: 'Too many registration attempts from this IP, please try again later.',
});

const attackSimLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  limit: positiveInt(process.env.ATTACK_SIM_RATE_LIMIT_MAX, 10),
  message: 'Too many attack simulation requests, please slow down.',
});

module.exports = {
  loginLimiter,
  registerLimiter,
  attackSimLimiter,
};
