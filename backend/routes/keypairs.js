/* ============================================================
   routes/keypairs.js — Key Pair Management (Phase 3)
   Private keys NEVER stored on server
   ============================================================ */
const express  = require('express');
const KeyPair  = require('../models/KeyPair');
const { addBlock } = require('../utils/blockchain');
const { protect }  = require('../middleware/auth');
const {
  isValidObjectId,
  isNonEmptyString,
  optionalString,
  handleRouteError,
} = require('../utils/http');

const router = express.Router();

const ALGORITHMS = ['RSA-PSS', 'ECDSA'];

/* POST /api/keypairs/generate */
router.post('/generate', protect, async (req, res) => {
  try {
    const { label, algorithm, publicKey, fingerprint } = req.body || {};
    if (!isNonEmptyString(label) || !isNonEmptyString(publicKey)) {
      return res.status(400).json({ message: 'Label and public key are required' });
    }

    const cleanAlgo = algorithm === undefined || algorithm === '' ? 'RSA-PSS' : algorithm;
    if (typeof cleanAlgo !== 'string' || !ALGORITHMS.includes(cleanAlgo)) {
      return res.status(400).json({ message: 'Unsupported key algorithm' });
    }

    const cleanPub = publicKey.trim();
    if (!cleanPub.includes('-----BEGIN PUBLIC KEY-----') || !cleanPub.includes('-----END PUBLIC KEY-----')) {
      return res.status(400).json({ message: 'Invalid public key PEM format' });
    }

    const cleanFingerprint = optionalString(fingerprint, 128);
    if (cleanFingerprint === null) {
      return res.status(400).json({ message: 'Invalid fingerprint format' });
    }

    const keyPair = new KeyPair({
      userId:      req.user._id,
      label:       label.trim(),
      algorithm:   cleanAlgo,
      publicKey:   cleanPub,
      fingerprint: cleanFingerprint,
      status:      'active',
    });
    await keyPair.validate();

    const block = await addBlock({
      type:        'keypair_generated',
      did:         req.user.did,
      userId:      req.user._id.toString(),
      label:       keyPair.label,
      algorithm:   cleanAlgo,
      fingerprint: cleanFingerprint,
      timestamp:   new Date().toISOString(),
    });

    await KeyPair.updateMany(
      { userId: req.user._id, status: 'active' },
      { status: 'archived', archivedAt: new Date() }
    );

    keyPair.blockHash  = block.hash;
    keyPair.blockIndex = block.index;
    await keyPair.save();

    res.status(201).json({
      message: 'Key pair generated and anchored to blockchain',
      keyPair: {
        _id:         keyPair._id,
        label:       keyPair.label,
        algorithm:   keyPair.algorithm,
        publicKey:   keyPair.publicKey,
        fingerprint: keyPair.fingerprint,
        status:      keyPair.status,
        blockIndex:  keyPair.blockIndex,
        createdAt:   keyPair.createdAt,
      },
    });
  } catch (err) {
    handleRouteError(res, 'Keypair error', err);
  }
});

/* GET /api/keypairs/active */
router.get('/active', protect, async (req, res) => {
  try {
    const keyPair = await KeyPair.findOne({ userId: req.user._id, status: 'active' });
    res.json({ keyPair: keyPair || null });
  } catch (err) {
    handleRouteError(res, 'Get active keypair error', err);
  }
});

/* GET /api/keypairs */
router.get('/', protect, async (req, res) => {
  try {
    const keyPairs = await KeyPair.find({ userId: req.user._id }).sort({ createdAt: -1 });
    res.json({ keyPairs, count: keyPairs.length });
  } catch (err) {
    handleRouteError(res, 'List keypairs error', err);
  }
});

/* GET /api/keypairs/:id */
router.get('/:id', protect, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid key pair ID' });
    }
    const keyPair = await KeyPair.findOne({ _id: req.params.id, userId: req.user._id });
    if (!keyPair) return res.status(404).json({ message: 'Key pair not found' });
    res.json({ keyPair });
  } catch (err) {
    handleRouteError(res, 'Get keypair error', err);
  }
});

module.exports = router;
