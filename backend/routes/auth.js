/* ============================================================
   routes/auth.js — Register + Login
   ============================================================ */
const express  = require('express');
const jwt      = require('jsonwebtoken');
const User     = require('../models/User');
const { addBlock, createGenesisBlock } = require('../utils/blockchain');
const { isNonEmptyString, handleRouteError } = require('../utils/http');
const { loginLimiter, registerLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const EMAIL_RE    = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

function signToken(userId) {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }
  return jwt.sign({ id: userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

/* POST /api/auth/register */
router.post('/register', registerLimiter, async (req, res) => {
  try {
    const { firstName, lastName, email, username, password } = req.body || {};
    if (
      !isNonEmptyString(firstName) ||
      !isNonEmptyString(lastName) ||
      !isNonEmptyString(email) ||
      !isNonEmptyString(username) ||
      typeof password !== 'string' || !password
    ) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    const cleanEmail    = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();

    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (!USERNAME_RE.test(cleanUsername)) {
      return res.status(400).json({ message: 'Username must be 3–20 characters (letters, numbers, underscore only)' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: 'Password must be between 8 and 128 characters' });
    }

    if (await User.findOne({ email: cleanEmail })) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    if (await User.findOne({ username: cleanUsername })) {
      return res.status(409).json({ message: 'Username already taken' });
    }

    const user = new User({
      firstName: firstName.trim(),
      lastName:  lastName.trim(),
      email:     cleanEmail,
      username:  cleanUsername,
      password,
    });
    await user.save();

    let block;
    try {
      await createGenesisBlock();
      block = await addBlock({
        type:      'identity_registration',
        did:       user.did,
        username:  user.username,
        name:      `${user.firstName} ${user.lastName}`,
        email:     user.email,
        timestamp: new Date().toISOString(),
      });
    } catch (blockErr) {
      /* Roll back orphan user record if blockchain anchoring fails */
      await User.deleteOne({ _id: user._id }).catch(() => {});
      throw blockErr;
    }

    user.blockHash  = block.hash;
    user.blockIndex = block.index;
    await user.save();

    res.status(201).json({
      message: 'Identity created and anchored to blockchain',
      token: signToken(user._id),
      user:  user.toSafeObject(),
      block: { index: block.index, hash: block.hash },
    });
  } catch (err) {
    handleRouteError(res, 'Register error', err);
  }
});

/* POST /api/auth/login */
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!isNonEmptyString(email) || typeof password !== 'string' || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    res.json({
      message: 'Login successful',
      token: signToken(user._id),
      user:  user.toSafeObject(),
    });
  } catch (err) {
    handleRouteError(res, 'Login error', err);
  }
});

module.exports = router;
