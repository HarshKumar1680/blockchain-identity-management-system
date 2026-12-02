/* ============================================================
   models/SystemState.js — Security Status & Incident Log
   Tracks Healthy / Under Attack / Recovery in Progress / Healthy Restored
   ============================================================ */
const mongoose = require('mongoose');

const compromisedBlockSchema = new mongoose.Schema({
  index:        { type: Number, required: true },
  reason:       { type: String, required: true },
  expectedHash: { type: String },
  actualHash:   { type: String },
}, { _id: false });

const securityEventSchema = new mongoose.Schema({
  status:     { type: String, required: true },
  type:       { type: String, required: true },
  message:    { type: String, required: true },
  actor:      { type: String, default: 'system' },
  blockIndex: { type: Number },
  timestamp:  { type: Date, default: Date.now },
}, { _id: false });

const systemStateSchema = new mongoose.Schema({
  key:               { type: String, unique: true, default: 'primary' },
  status:            { type: String, enum: ['healthy', 'under_attack', 'recovering', 'restored'], default: 'healthy' },
  lastCheckedAt:     { type: Date, default: Date.now },
  lastAttackAt:      { type: Date },
  lastRecoveredAt:   { type: Date },
  compromisedBlocks: [compromisedBlockSchema],
  activeAttack: {
    attackType:       { type: String },
    targetBlockIndex: { type: Number },
    description:      { type: String },
    simulatedAt:      { type: Date },
  },
  events: [securityEventSchema],
}, { timestamps: true });

module.exports = mongoose.model('SystemState', systemStateSchema);
