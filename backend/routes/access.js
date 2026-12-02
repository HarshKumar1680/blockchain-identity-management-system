/* ============================================================
   routes/access.js — Access Control, Consent & Audit Log
   ============================================================ */
const express  = require('express');
const User     = require('../models/User');
const Document = require('../models/Document');
const Grant    = require('../models/Grant');
const Block    = require('../models/Block');
const { addBlock } = require('../utils/blockchain');
const { protect }  = require('../middleware/auth');
const {
  isValidObjectId,
  isNonEmptyString,
  optionalString,
  handleRouteError,
} = require('../utils/http');

const router = express.Router();

const ACCESS_LEVELS  = ['view', 'verify', 'full'];
const EXPIRY_OPTIONS = ['1d', '7d', '30d', '90d', 'never'];

function computeExpiresAt(expiry) {
  if (!expiry || expiry === 'never') return null;
  const map  = { '1d': 1, '7d': 7, '30d': 30, '90d': 90 };
  const days = map[expiry];
  if (!days) return null;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

/* POST /api/access/grant */
router.post('/grant', protect, async (req, res) => {
  try {
    const { target, level, expiry, purpose, docIds } = req.body || {};
    if (!isNonEmptyString(target)) {
      return res.status(400).json({ message: 'Target user is required' });
    }

    const cleanLevel  = level === undefined || level === '' ? 'view' : level;
    const cleanExpiry = expiry === undefined || expiry === '' ? '30d' : expiry;
    if (typeof cleanLevel !== 'string' || !ACCESS_LEVELS.includes(cleanLevel)) {
      return res.status(400).json({ message: 'Invalid access level' });
    }
    if (typeof cleanExpiry !== 'string' || !EXPIRY_OPTIONS.includes(cleanExpiry)) {
      return res.status(400).json({ message: 'Invalid expiry option' });
    }

    const cleanPurpose = optionalString(purpose, 300);
    if (cleanPurpose === null) {
      return res.status(400).json({ message: 'Purpose must be a text string' });
    }

    const normalizedTarget = target.trim().toLowerCase();
    const grantee = await User.findOne({
      $or: [{ username: normalizedTarget }, { email: normalizedTarget }],
    });
    if (!grantee) return res.status(404).json({ message: `User "${target.trim()}" not found` });
    if (grantee._id.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot grant access to yourself' });
    }

    let resolvedDocs = [];
    let docNames     = [];
    if (docIds !== undefined && docIds !== null) {
      if (!Array.isArray(docIds)) {
        return res.status(400).json({ message: 'docIds must be an array' });
      }
      const validIds = docIds.filter(id => isValidObjectId(String(id)));
      if (validIds.length !== docIds.length) {
        return res.status(400).json({ message: 'One or more document IDs are invalid' });
      }
      if (validIds.length > 0) {
        resolvedDocs = await Document.find({ _id: { $in: validIds }, userId: req.user._id, status: 'active' });
        docNames     = resolvedDocs.map(d => d.name);
      }
    }

    const expiresAt = computeExpiresAt(cleanExpiry);
    const grant = new Grant({
      grantorId:       req.user._id,
      granteeId:       grantee._id,
      granteeUsername: grantee.username,
      granteeEmail:    grantee.email,
      docIds:          resolvedDocs.map(d => d._id),
      docNames,
      level:           cleanLevel,
      purpose:         cleanPurpose,
      expiry:          cleanExpiry,
      expiresAt,
    });
    await grant.validate();

    const block = await addBlock({
      type:            'access_granted',
      grantorDid:      req.user.did,
      granteeDid:      grantee.did,
      granteeUsername: grantee.username,
      level:           cleanLevel,
      purpose:         cleanPurpose,
      docNames,
      expiresAt:       expiresAt ? expiresAt.toISOString() : 'never',
      timestamp:       new Date().toISOString(),
    });

    grant.blockHash  = block.hash;
    grant.blockIndex = block.index;
    await grant.save();
    res.status(201).json({ message: 'Access granted successfully', grant });
  } catch (err) {
    handleRouteError(res, 'Grant error', err);
  }
});

/* GET /api/access/grants */
router.get('/grants', protect, async (req, res) => {
  try {
    const grants = await Grant.find({ grantorId: req.user._id }).sort({ createdAt: -1 });
    res.json({ grants, count: grants.length });
  } catch (err) {
    handleRouteError(res, 'Get grants error', err);
  }
});

/* DELETE /api/access/grant/:id */
router.delete('/grant/:id', protect, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid grant ID' });
    }
    const grant = await Grant.findOne({ _id: req.params.id, grantorId: req.user._id });
    if (!grant) return res.status(404).json({ message: 'Grant not found' });
    if (grant.status === 'revoked') return res.status(400).json({ message: 'Grant already revoked' });

    await addBlock({
      type:            'access_revoked',
      grantorDid:      req.user.did,
      granteeUsername: grant.granteeUsername,
      grantId:         grant._id.toString(),
      timestamp:       new Date().toISOString(),
    });

    grant.status    = 'revoked';
    grant.revokedAt = new Date();
    await grant.save();
    res.json({ message: 'Access revoked and recorded on blockchain', grant });
  } catch (err) {
    handleRouteError(res, 'Revoke grant error', err);
  }
});

/* GET /api/access/audit */
router.get('/audit', protect, async (req, res) => {
  try {
    const consentTypes = [
      'access_granted',
      'access_revoked',
      'document_upload',
      'document_revocation',
      'keypair_generated',
    ];
    const blocks = await Block.find({
      $or: [
        { 'data.grantorDid': req.user.did },
        { 'data.did':        req.user.did },
        { 'data.userId':     req.user._id.toString() },
      ],
      'data.type': { $in: consentTypes },
    }).sort({ index: -1 }).limit(50);

    const log = blocks.map(b => ({
      action:     b.data.type,
      details:    b.data,
      blockIndex: b.index,
      blockHash:  b.hash,
      timestamp:  b.timestamp,
    }));
    res.json({ log, count: log.length });
  } catch (err) {
    handleRouteError(res, 'Audit log error', err);
  }
});

module.exports = router;
