/* ============================================================
   routes/blockchain.js — Chain, Stats, Verify, Status,
   Attack Simulation & Recovery
   ============================================================ */
const express = require('express');
const Block   = require('../models/Block');
const { protect }          = require('../middleware/auth');
const { attackSimLimiter } = require('../middleware/rateLimit');
const {
  inspectChain,
  getChainStats,
  getSystemStatus,
  simulateAttack,
  recoverChain,
  createGenesisBlock,
  isAttackSimulationEnabled,
} = require('../utils/blockchain');
const { handleRouteError } = require('../utils/http');

const router = express.Router();

function requireAttackSimulationEnabled(req, res, next) {
  if (!isAttackSimulationEnabled()) {
    return res.status(403).json({ message: 'Attack simulation is disabled in this environment' });
  }
  next();
}

router.get('/chain', async (req, res) => {
  try {
    await createGenesisBlock();
    const blocks = await Block.find().sort({ index: 1 });
    const inspection = await inspectChain();
    res.json({
      blocks,
      length: blocks.length,
      isValid: inspection.isValid,
      compromisedIndices: inspection.compromisedBlocks.map(b => b.index),
    });
  } catch (err) {
    handleRouteError(res, 'Chain fetch error', err);
  }
});

router.get('/stats', async (req, res) => {
  try {
    await createGenesisBlock();
    res.json(await getChainStats());
  } catch (err) {
    handleRouteError(res, 'Stats error', err);
  }
});

router.get('/status', async (req, res) => {
  try {
    await createGenesisBlock();
    const logScan = req.query.scan === 'true';
    res.json(await getSystemStatus({ logScan }));
  } catch (err) {
    handleRouteError(res, 'Status error', err);
  }
});

router.get('/verify', async (req, res) => {
  try {
    await createGenesisBlock();
    const summary = await getSystemStatus({ logScan: true });
    res.json({
      isValid:           summary.isValid,
      status:            summary.status,
      label:             summary.label,
      compromisedBlocks: summary.compromisedBlocks,
      message:           summary.isValid ? 'Chain is valid' : 'Chain integrity compromised!',
    });
  } catch (err) {
    handleRouteError(res, 'Verify chain error', err);
  }
});

router.post('/scan', protect, async (req, res) => {
  try {
    await createGenesisBlock();
    const summary = await getSystemStatus({ actor: req.user.username, logScan: true });
    res.json({
      message: summary.isValid ? 'Integrity scan passed' : 'Tampering detected!',
      system:  summary,
    });
  } catch (err) {
    handleRouteError(res, 'Scan chain error', err);
  }
});

router.post('/simulate-attack', attackSimLimiter, protect, requireAttackSimulationEnabled, async (req, res) => {
  try {
    const attackType = typeof req.body?.attackType === 'string' ? req.body.attackType : 'tamper_data';
    const allowed    = ['tamper_data', 'break_link', 'fake_block'];
    if (!allowed.includes(attackType)) {
      return res.status(400).json({ message: 'Invalid attack type. Use tamper_data, break_link, or fake_block.' });
    }
    const result = await simulateAttack(attackType, req.user.username);
    res.json(result);
  } catch (err) {
    handleRouteError(res, 'Simulate attack error', err);
  }
});

router.post('/recover', protect, async (req, res) => {
  try {
    const result = await recoverChain(req.user.username);
    res.json(result);
  } catch (err) {
    handleRouteError(res, 'Recover chain error', err);
  }
});

router.get('/block/:index', async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.index)) {
      return res.status(400).json({ message: 'Block index must be a non-negative integer' });
    }
    const block = await Block.findOne({ index: parseInt(req.params.index, 10) });
    if (!block) return res.status(404).json({ message: 'Block not found' });
    res.json({ block });
  } catch (err) {
    handleRouteError(res, 'Get block error', err);
  }
});

router.get('/latest', async (req, res) => {
  try {
    const block = await Block.findOne().sort({ index: -1 });
    res.json({ block: block || null });
  } catch (err) {
    handleRouteError(res, 'Latest block error', err);
  }
});

module.exports = router;
