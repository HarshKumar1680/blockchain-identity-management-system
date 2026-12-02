/* ============================================================
   routes/documents.js — Document Upload, Verify, Revoke
   ============================================================ */
const express  = require('express');
const Document = require('../models/Document');
const { addBlock }  = require('../utils/blockchain');
const { protect }   = require('../middleware/auth');
const {
  isValidObjectId,
  isNonEmptyString,
  optionalString,
  handleRouteError,
} = require('../utils/http');

const router = express.Router();

const SHA256_RE = /^[a-f0-9]{64}$/i;
const DOC_TYPES = ['identity', 'certificate', 'license', 'medical', 'financial', 'other'];

/* POST /api/documents/upload */
router.post('/upload', protect, async (req, res) => {
  try {
    const { name, type, description, hash, fileName, fileSize, mimeType } = req.body || {};
    if (!isNonEmptyString(name) || !isNonEmptyString(hash)) {
      return res.status(400).json({ message: 'Name and hash are required' });
    }
    const cleanHash = hash.trim().toLowerCase();
    if (!SHA256_RE.test(cleanHash)) {
      return res.status(400).json({ message: 'Invalid SHA-256 hash format' });
    }

    const cleanType = type === undefined || type === '' ? 'other' : type;
    if (typeof cleanType !== 'string' || !DOC_TYPES.includes(cleanType)) {
      return res.status(400).json({ message: 'Invalid document type' });
    }

    const cleanDesc     = optionalString(description, 500);
    const cleanFileName = optionalString(fileName, 255);
    const cleanMimeType = optionalString(mimeType, 120);
    if (cleanDesc === null || cleanFileName === null || cleanMimeType === null) {
      return res.status(400).json({ message: 'Invalid string field in document metadata' });
    }

    const parsedSize = fileSize === undefined || fileSize === null ? 0 : Number(fileSize);
    if (!Number.isFinite(parsedSize) || parsedSize < 0) {
      return res.status(400).json({ message: 'Invalid file size' });
    }

    const existing = await Document.findOne({ userId: req.user._id, hash: cleanHash, status: 'active' });
    if (existing) {
      return res.status(409).json({ message: 'This document has already been uploaded', document: existing });
    }

    const doc = new Document({
      userId:      req.user._id,
      name:        name.trim(),
      type:        cleanType,
      description: cleanDesc,
      hash:        cleanHash,
      fileName:    cleanFileName,
      fileSize:    parsedSize,
      mimeType:    cleanMimeType,
      status:      'active',
    });
    await doc.validate();

    const block = await addBlock({
      type:      'document_upload',
      userId:    req.user._id.toString(),
      did:       req.user.did,
      docName:   doc.name,
      docType:   doc.type,
      hash:      doc.hash,
      fileName:  cleanFileName || 'unknown',
      timestamp: new Date().toISOString(),
    });

    doc.blockHash  = block.hash;
    doc.blockIndex = block.index;
    await doc.save();

    res.status(201).json({
      message: 'Document anchored to blockchain',
      document: doc,
      block: { index: block.index, hash: block.hash },
    });
  } catch (err) {
    handleRouteError(res, 'Document upload error', err);
  }
});

/* GET /api/documents */
router.get('/', protect, async (req, res) => {
  try {
    const documents = await Document.find({ userId: req.user._id }).sort({ createdAt: -1 });
    res.json({ documents, count: documents.length });
  } catch (err) {
    handleRouteError(res, 'List documents error', err);
  }
});

/* GET /api/documents/:id */
router.get('/:id', protect, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid document ID' });
    }
    const doc = await Document.findOne({ _id: req.params.id, userId: req.user._id });
    if (!doc) return res.status(404).json({ message: 'Document not found' });
    res.json({ document: doc });
  } catch (err) {
    handleRouteError(res, 'Get document error', err);
  }
});

/* POST /api/documents/verify */
router.post('/verify', protect, async (req, res) => {
  try {
    const { hash } = req.body || {};
    if (!isNonEmptyString(hash) || !SHA256_RE.test(hash.trim())) {
      return res.status(400).json({ message: 'Valid SHA-256 hash required' });
    }
    const cleanHash = hash.trim().toLowerCase();
    const doc = await Document.findOne({ userId: req.user._id, hash: cleanHash }).sort({ status: 1, createdAt: -1 });
    if (!doc) return res.json({ found: false, message: 'Hash not found in blockchain' });
    res.json({ found: true, document: doc, message: 'Document verified on blockchain' });
  } catch (err) {
    handleRouteError(res, 'Verify document error', err);
  }
});

/* DELETE /api/documents/:id */
router.delete('/:id', protect, async (req, res) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid document ID' });
    }
    const doc = await Document.findOne({ _id: req.params.id, userId: req.user._id });
    if (!doc) return res.status(404).json({ message: 'Document not found' });
    if (doc.status === 'revoked') return res.status(400).json({ message: 'Document is already revoked' });

    await addBlock({
      type:      'document_revocation',
      userId:    req.user._id.toString(),
      did:       req.user.did,
      docId:     doc._id.toString(),
      docName:   doc.name,
      docHash:   doc.hash,
      timestamp: new Date().toISOString(),
    });

    doc.status    = 'revoked';
    doc.revokedAt = new Date();
    await doc.save();
    res.json({ message: 'Document revoked and recorded on blockchain', document: doc });
  } catch (err) {
    handleRouteError(res, 'Revoke document error', err);
  }
});

module.exports = router;
