/* ============================================================
   models/ChainSnapshot.js — Verified Immutable Block Snapshots
   Used to verify chain completeness and recover from tampering
   ============================================================ */
const mongoose = require('mongoose');

const chainSnapshotSchema = new mongoose.Schema({
  index:        { type: Number, required: true, unique: true },
  timestamp:    { type: Date,   required: true },
  data:         { type: mongoose.Schema.Types.Mixed, required: true },
  previousHash: { type: String, required: true },
  hash:         { type: String, required: true },
  nonce:        { type: Number, required: true },
  difficulty:   { type: Number, required: true },
  capturedAt:   { type: Date,   default: Date.now },
}, { timestamps: false });

module.exports = mongoose.model('ChainSnapshot', chainSnapshotSchema);
