/* ============================================================
   routes/user.js — User Profile
   ============================================================ */
const express          = require('express');
const { protect }      = require('../middleware/auth');
const { handleRouteError } = require('../utils/http');

const router = express.Router();

router.get('/me', protect, async (req, res) => {
  try {
    res.json({ user: req.user.toSafeObject() });
  } catch (err) {
    handleRouteError(res, 'User profile error', err);
  }
});

module.exports = router;
