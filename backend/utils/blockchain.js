/* ============================================================
   utils/blockchain.js — SHA-256 Hashing, Proof-of-Work Miner,
   Integrity Inspection, Attack Simulation & Snapshot Recovery
   ============================================================ */
const crypto        = require('crypto');
const Block         = require('../models/Block');
const ChainSnapshot = require('../models/ChainSnapshot');
const SystemState   = require('../models/SystemState');

const GENESIS_PREV_HASH = '0000000000000000';

const STATUS_LABELS = {
  healthy:      'Healthy',
  under_attack: 'Under Attack',
  recovering:   'Recovery in Progress',
  restored:     'Healthy Restored',
};

const ATTACK_DESCRIPTIONS = {
  tamper_data: 'Simulated unauthorized modification of block payload data without valid Proof-of-Work.',
  break_link:  'Simulated cryptographic chain link corruption (broken previousHash pointer).',
  fake_block:  'Simulated injection of a forged block without valid Proof-of-Work.',
};

/* ---- Serialize chain mutations to avoid index race conditions ---- */
let chainLock = Promise.resolve();
function withChainLock(task) {
  const run = chainLock.then(task, task);
  chainLock = run.catch(() => {});
  return run;
}

function getDifficulty() {
  const parsed = parseInt(process.env.MINING_DIFFICULTY, 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) return parsed;
  return 3;
}

function isAttackSimulationEnabled() {
  const flag = process.env.ENABLE_ATTACK_SIMULATION;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

function canonicalize(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        out[key] = canonicalize(value[key]);
      }
    }
    return out;
  }
  return value;
}

function sha256(data) {
  return crypto.createHash('sha256').update(JSON.stringify(canonicalize(data))).digest('hex');
}

function computeHash(index, previousHash, timestamp, data, nonce) {
  const isoTime = timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString();
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({
      index,
      previousHash,
      timestamp: isoTime,
      data: canonicalize(data),
      nonce,
    }))
    .digest('hex');
}

function mineBlock(index, previousHash, data, difficulty) {
  const target    = '0'.repeat(difficulty);
  const timestamp = new Date();
  const cleanData = canonicalize(data);
  let nonce = 0;
  let hash  = '';
  while (true) {
    hash = computeHash(index, previousHash, timestamp, cleanData, nonce);
    if (hash.startsWith(target)) break;
    nonce++;
  }
  return { hash, nonce, timestamp, data: cleanData };
}

async function ensureSystemState() {
  let state = await SystemState.findOne({ key: 'primary' });
  if (!state) {
    state = await SystemState.create({
      key: 'primary',
      status: 'healthy',
      lastCheckedAt: new Date(),
      compromisedBlocks: [],
      events: [{
        status: 'healthy',
        type: 'system_initialized',
        message: 'Blockchain integrity monitor initialized in Healthy state.',
        actor: 'system',
        timestamp: new Date(),
      }],
    });
  }
  return state;
}

function pushEvent(state, event) {
  state.events.unshift({
    status:     event.status,
    type:       event.type,
    message:    event.message,
    actor:      event.actor || 'system',
    blockIndex: event.blockIndex,
    timestamp:  new Date(),
  });
  if (state.events.length > 50) {
    state.events = state.events.slice(0, 50);
  }
}

async function saveBlockWithSnapshot(blockDoc) {
  const block = new Block(blockDoc);
  await block.save();
  await ChainSnapshot.findOneAndUpdate(
    { index: block.index },
    {
      index:        block.index,
      timestamp:    block.timestamp,
      data:         block.data,
      previousHash: block.previousHash,
      hash:         block.hash,
      nonce:        block.nonce,
      difficulty:   block.difficulty,
      capturedAt:   new Date(),
    },
    { upsert: true, new: true }
  );
  return block;
}

async function createGenesisBlockUnlocked() {
  const existing = await Block.findOne({ index: 0 });
  if (existing) {
    const existingSnap = await ChainSnapshot.findOne({ index: 0 });
    if (!existingSnap) {
      await ChainSnapshot.create({
        index:        existing.index,
        timestamp:    existing.timestamp,
        data:         existing.data,
        previousHash: existing.previousHash,
        hash:         existing.hash,
        nonce:        existing.nonce,
        difficulty:   existing.difficulty,
        capturedAt:   new Date(),
      });
    }
    await ensureSystemState();
    return existing;
  }

  const difficulty = getDifficulty();
  const rawData = {
    type:    'genesis',
    message: 'BlockID Genesis Block — Blockchain Identity System',
    creator: 'BlockID',
  };
  const { hash, nonce, timestamp, data } = mineBlock(0, GENESIS_PREV_HASH, rawData, difficulty);
  const genesis = await saveBlockWithSnapshot({
    index: 0,
    timestamp,
    data,
    previousHash: GENESIS_PREV_HASH,
    hash,
    nonce,
    difficulty,
  });
  await ensureSystemState();
  console.log('✓ Genesis block created:', hash.substring(0, 16) + '...');
  return genesis;
}

async function createGenesisBlock() {
  const [hasGenesis, hasSnap, recovering] = await Promise.all([
    Block.exists({ index: 0 }),
    ChainSnapshot.exists({ index: 0 }),
    SystemState.exists({ key: 'primary', status: 'recovering' }),
  ]);
  if (recovering || (hasGenesis && hasSnap)) {
    return null;
  }
  return withChainLock(createGenesisBlockUnlocked);
}

function validateBlockSequence(blocks, snapshots = [], defaultDifficulty = getDifficulty()) {
  const compromised = [];
  const seenIndices = new Set();
  const flagBlock = (index, reason, expectedHash = '', actualHash = '') => {
    if (!seenIndices.has(index)) {
      seenIndices.add(index);
      compromised.push({ index, reason, expectedHash, actualHash });
    }
  };

  for (let i = 0; i < blocks.length; i++) {
    const current = blocks[i];
    const diff    = current.difficulty || defaultDifficulty;
    const target  = '0'.repeat(diff);

    if (current.index !== i) {
      flagBlock(current.index, 'index_mismatch', String(i), String(current.index));
    }

    if (i === 0) {
      if (current.previousHash !== GENESIS_PREV_HASH) {
        flagBlock(current.index, 'tampered_genesis', GENESIS_PREV_HASH, current.previousHash);
      }
    } else {
      const previous = blocks[i - 1];
      if (current.previousHash !== previous.hash) {
        flagBlock(current.index, 'broken_link', previous.hash, current.previousHash);
      }
    }

    const recomputed = computeHash(
      current.index,
      current.previousHash,
      current.timestamp,
      current.data,
      current.nonce
    );

    if (recomputed !== current.hash) {
      flagBlock(current.index, 'hash_mismatch', recomputed, current.hash);
    } else if (!current.hash.startsWith(target)) {
      flagBlock(current.index, 'invalid_pow', `${target}...`, current.hash);
    }
  }

  if (snapshots.length > 0) {
    const blockByIndex = new Map(blocks.map(b => [b.index, b]));
    for (const snap of snapshots) {
      const b = blockByIndex.get(snap.index);
      if (!b) {
        flagBlock(snap.index, 'missing_block', snap.hash, 'missing');
      } else if (b.hash !== snap.hash) {
        flagBlock(snap.index, 'snapshot_mismatch', snap.hash, b.hash);
      }
    }
    for (const b of blocks) {
      if (b.index >= snapshots.length) {
        flagBlock(b.index, 'unauthorized_block', 'not_in_snapshot', b.hash);
      }
    }
  }

  return {
    isValid: compromised.length === 0,
    totalBlocks: blocks.length,
    compromisedBlocks: compromised.sort((a, b) => a.index - b.index),
    checkedAt: new Date(),
  };
}

async function ensureSnapshotsForValidChainUnlocked() {
  const blocks    = await Block.find().sort({ index: 1 }).lean();
  const snapCount = await ChainSnapshot.countDocuments();
  if (blocks.length === 0 || snapCount === blocks.length) return;

  const check = validateBlockSequence(blocks, [], getDifficulty());
  if (!check.isValid) return;

  for (const b of blocks) {
    await ChainSnapshot.findOneAndUpdate(
      { index: b.index },
      {
        index:        b.index,
        timestamp:    b.timestamp,
        data:         b.data,
        previousHash: b.previousHash,
        hash:         b.hash,
        nonce:        b.nonce,
        difficulty:   b.difficulty,
        capturedAt:   new Date(),
      },
      { upsert: true }
    );
  }
}

async function inspectChain() {
  const blocks    = await Block.find().sort({ index: 1 }).lean();
  const snapshots = await ChainSnapshot.find().sort({ index: 1 }).lean();
  return validateBlockSequence(blocks, snapshots, getDifficulty());
}

async function validateChain() {
  const result = await inspectChain();
  return result.isValid;
}

function addBlockUnlocked(data) {
  return (async () => {
    await createGenesisBlockUnlocked();
    await ensureSnapshotsForValidChainUnlocked();

    const inspection = await inspectChain();
    if (!inspection.isValid) {
      const state = await ensureSystemState();
      state.status            = 'under_attack';
      state.lastCheckedAt     = new Date();
      state.lastAttackAt      = state.lastAttackAt || new Date();
      state.compromisedBlocks = inspection.compromisedBlocks;
      await state.save();
      const err = new Error('Blockchain integrity compromised — please recover the chain before writing new records');
      err.statusCode = 409;
      throw err;
    }

    const difficulty = getDifficulty();
    const lastBlock  = await Block.findOne().sort({ index: -1 });
    const index      = lastBlock.index + 1;
    const { hash, nonce, timestamp, data: cleanData } = mineBlock(index, lastBlock.hash, data, difficulty);

    return saveBlockWithSnapshot({
      index,
      timestamp,
      data: cleanData,
      previousHash: lastBlock.hash,
      hash,
      nonce,
      difficulty,
    });
  })();
}

function addBlock(data) {
  return withChainLock(() => addBlockUnlocked(data));
}

function formatStatusResponse(state, stats) {
  return {
    status:                  state.status,
    label:                   STATUS_LABELS[state.status] || 'Healthy',
    isValid:                 stats.isValid,
    totalBlocks:             stats.totalBlocks,
    totalIdentities:         stats.totalIdentities,
    difficulty:              stats.difficulty,
    attackSimulationEnabled: isAttackSimulationEnabled(),
    compromisedBlocks:       state.compromisedBlocks || [],
    activeAttack:            state.activeAttack || null,
    lastCheckedAt:           state.lastCheckedAt,
    lastAttackAt:            state.lastAttackAt || null,
    lastRecoveredAt:         state.lastRecoveredAt || null,
    events:                  (state.events || []).slice(0, 20),
  };
}

async function getSystemStatus({ actor = 'system', logScan = false } = {}) {
  const state = await ensureSystemState();
  const totalBlocks     = await Block.countDocuments();
  const totalIdentities = await Block.countDocuments({ 'data.type': 'identity_registration' });
  const difficulty      = getDifficulty();

  if (state.status === 'recovering') {
    return formatStatusResponse(state, {
      isValid: false,
      totalBlocks,
      totalIdentities,
      difficulty,
    });
  }

  const inspection = await inspectChain();
  state.lastCheckedAt = new Date();

  if (!inspection.isValid) {
    const newlyDetected = state.status !== 'under_attack';
    state.status            = 'under_attack';
    state.compromisedBlocks = inspection.compromisedBlocks;
    if (newlyDetected) {
      state.lastAttackAt = new Date();
      pushEvent(state, {
        status:     'under_attack',
        type:       'attack_detected',
        message:    `Tampering detected on ${inspection.compromisedBlocks.length} block(s): ${inspection.compromisedBlocks.map(b => '#' + b.index + ' (' + b.reason + ')').join(', ')}.`,
        actor,
        blockIndex: inspection.compromisedBlocks[0]?.index,
      });
    } else if (logScan) {
      pushEvent(state, {
        status:     'under_attack',
        type:       'integrity_scan',
        message:    `Integrity scan confirmed ${inspection.compromisedBlocks.length} compromised block(s). Recovery required.`,
        actor,
      });
    }
    await state.save();
  } else {
    state.compromisedBlocks = [];
    if (state.status === 'under_attack') {
      state.status = 'restored';
      state.lastRecoveredAt = new Date();
    }
    if (logScan) {
      pushEvent(state, {
        status:  state.status,
        type:    'integrity_scan',
        message: `Integrity scan passed: all ${totalBlocks} block(s) verified intact.`,
        actor,
      });
    }
    await state.save();
  }

  return formatStatusResponse(state, {
    isValid: inspection.isValid,
    totalBlocks,
    totalIdentities,
    difficulty,
  });
}

async function getChainStats() {
  const summary = await getSystemStatus();
  return {
    totalBlocks:     summary.totalBlocks,
    difficulty:      summary.difficulty,
    isValid:         summary.isValid,
    totalIdentities: summary.totalIdentities,
    status:          summary.status,
    label:           summary.label,
  };
}

function simulateAttack(attackType = 'tamper_data', actor = 'system') {
  return withChainLock(async () => {
    const allowedTypes = ['tamper_data', 'break_link', 'fake_block'];
    const chosenType   = allowedTypes.includes(attackType) ? attackType : 'tamper_data';

    await createGenesisBlockUnlocked();
    await ensureSnapshotsForValidChainUnlocked();

    const blocks = await Block.find().sort({ index: 1 });
    if (!blocks.length) {
      const err = new Error('No blocks available to simulate attack');
      err.statusCode = 400;
      throw err;
    }

    const state = await ensureSystemState();
    const targetBlock = blocks.length > 1 ? blocks[blocks.length - 1] : blocks[0];
    let attackedIndex = targetBlock.index;

    if (chosenType === 'tamper_data') {
      const mutatedData = {
        ...(typeof targetBlock.data === 'object' && targetBlock.data !== null ? targetBlock.data : { raw: targetBlock.data }),
        _tampered: true,
        tamperedNote: 'Unauthorized payload alteration',
        tamperedAt: new Date().toISOString(),
      };
      await Block.updateOne({ _id: targetBlock._id }, { $set: { data: mutatedData } });
    } else if (chosenType === 'break_link') {
      if (targetBlock.index > 0) {
        await Block.updateOne(
          { _id: targetBlock._id },
          { $set: { previousHash: 'bad0000000000000corruptedlink00000000000000000000000000000000000' } }
        );
      } else {
        await Block.updateOne(
          { _id: targetBlock._id },
          { $set: { hash: 'bad0000000000000corruptedgenesis0000000000000000000000000000000' } }
        );
      }
    } else if (chosenType === 'fake_block') {
      const lastBlock = blocks[blocks.length - 1];
      attackedIndex   = lastBlock.index + 1;
      await Block.create({
        index:        attackedIndex,
        timestamp:    new Date(),
        data:         { type: 'unauthorized_injection', warning: 'Forged block injected without Proof-of-Work', injectedBy: actor },
        previousHash: lastBlock.hash,
        hash:         'deadbeef' + crypto.randomBytes(28).toString('hex'),
        nonce:        0,
        difficulty:   getDifficulty(),
      });
    }

    const inspection = await inspectChain();
    const now        = new Date();

    state.status            = 'under_attack';
    state.lastCheckedAt     = now;
    state.lastAttackAt      = now;
    state.compromisedBlocks = inspection.compromisedBlocks;
    state.activeAttack = {
      attackType:       chosenType,
      targetBlockIndex: attackedIndex,
      description:      ATTACK_DESCRIPTIONS[chosenType],
      simulatedAt:      now,
    };

    pushEvent(state, {
      status:     'under_attack',
      type:       'attack_simulated',
      message:    `${ATTACK_DESCRIPTIONS[chosenType]} (Target: Block #${attackedIndex})`,
      actor,
      blockIndex: attackedIndex,
    });
    pushEvent(state, {
      status:     'under_attack',
      type:       'attack_detected',
      message:    `Attack Detection Engine flagged ${inspection.compromisedBlocks.length} compromised block(s) — status transitioned to Under Attack.`,
      actor:      'detector',
      blockIndex: inspection.compromisedBlocks[0]?.index ?? attackedIndex,
    });
    await state.save();

    const totalBlocks     = await Block.countDocuments();
    const totalIdentities = await Block.countDocuments({ 'data.type': 'identity_registration' });

    return {
      message: `Attack simulated (${chosenType}) and detected on Block #${attackedIndex}`,
      inspection,
      system: formatStatusResponse(state, {
        isValid: false,
        totalBlocks,
        totalIdentities,
        difficulty: getDifficulty(),
      }),
    };
  });
}

function recoverChain(actor = 'system', { delayMs = 1200 } = {}) {
  return withChainLock(async () => {
    const state = await ensureSystemState();
    const initialCheck = await inspectChain();

    if (initialCheck.isValid && state.status !== 'under_attack') {
      const totalBlocks     = await Block.countDocuments();
      const totalIdentities = await Block.countDocuments({ 'data.type': 'identity_registration' });
      return {
        message: 'Blockchain is already valid; no recovery needed.',
        alreadyHealthy: true,
        system: formatStatusResponse(state, {
          isValid: true,
          totalBlocks,
          totalIdentities,
          difficulty: getDifficulty(),
        }),
      };
    }

    const snapshots = await ChainSnapshot.find().sort({ index: 1 }).lean();
    if (!snapshots.length) {
      const err = new Error('No verified chain snapshots available for automated recovery');
      err.statusCode = 409;
      throw err;
    }

    const snapValidation = validateBlockSequence(snapshots, [], getDifficulty());
    if (!snapValidation.isValid) {
      const err = new Error('Verified backup snapshots failed cryptographic validation');
      err.statusCode = 500;
      throw err;
    }

    const previousAttackType  = state.activeAttack?.attackType || 'detected_tampering';
    const compromisedCount    = initialCheck.compromisedBlocks.length;
    const currentBlocksCount  = await Block.countDocuments();
    const removedRogueBlocks  = Math.max(0, currentBlocksCount - snapshots.length);

    /* Transition DB state to recovering so concurrent status monitors observe it */
    state.status        = 'recovering';
    state.lastCheckedAt = new Date();
    pushEvent(state, {
      status:  'recovering',
      type:    'recovery_started',
      message: `Recovery initiated by ${actor}: isolating ${compromisedCount} compromised block(s) and restoring from ${snapshots.length} verified snapshot(s).`,
      actor,
    });
    await state.save();

    try {
      if (delayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }

      /* Restore exact verified blocks from ChainSnapshot */
      await Block.deleteMany({});
      await Block.insertMany(
        snapshots.map(s => ({
          index:        s.index,
          timestamp:    s.timestamp,
          data:         s.data,
          previousHash: s.previousHash,
          hash:         s.hash,
          nonce:        s.nonce,
          difficulty:   s.difficulty,
        }))
      );

      /* Anchor an immutable recovery audit block onto the repaired chain */
      const lastSnap   = snapshots[snapshots.length - 1];
      const difficulty = getDifficulty();
      const recIndex   = lastSnap.index + 1;
      const { hash, nonce, timestamp, data } = mineBlock(
        recIndex,
        lastSnap.hash,
        {
          type:               'chain_recovery',
          recoveredBy:        actor,
          previousAttackType,
          restoredFromHeight: lastSnap.index,
          compromisedCleared: compromisedCount,
          removedRogueBlocks,
          timestamp:          new Date().toISOString(),
        },
        difficulty
      );

      const recoveryBlock = await saveBlockWithSnapshot({
        index:        recIndex,
        timestamp,
        data,
        previousHash: lastSnap.hash,
        hash,
        nonce,
        difficulty,
      });

      const finalCheck = await inspectChain();
      if (!finalCheck.isValid) {
        throw new Error('Post-recovery chain validation failed');
      }

      const now = new Date();
      state.status            = 'restored';
      state.lastCheckedAt     = now;
      state.lastRecoveredAt   = now;
      state.compromisedBlocks = [];
      state.activeAttack      = undefined;
      pushEvent(state, {
        status:     'restored',
        type:       'recovery_completed',
        message:    `Recovery complete. Integrity verified across ${finalCheck.totalBlocks} blocks and anchored in Block #${recoveryBlock.index}.`,
        actor,
        blockIndex: recoveryBlock.index,
      });
      await state.save();

      const totalIdentities = await Block.countDocuments({ 'data.type': 'identity_registration' });

      return {
        message: 'Blockchain recovered and integrity restored',
        recoveryBlock: {
          index: recoveryBlock.index,
          hash:  recoveryBlock.hash,
        },
        restoredBlocksCount: snapshots.length,
        removedRogueBlocks,
        system: formatStatusResponse(state, {
          isValid: true,
          totalBlocks: finalCheck.totalBlocks,
          totalIdentities,
          difficulty,
        }),
      };
    } catch (err) {
      state.status        = 'under_attack';
      state.lastCheckedAt = new Date();
      pushEvent(state, {
        status:  'under_attack',
        type:    'recovery_failed',
        message: `Recovery attempt failed: ${err.message}`,
        actor,
      });
      await state.save();
      throw err;
    }
  });
}

module.exports = {
  sha256,
  computeHash,
  mineBlock,
  createGenesisBlock,
  addBlock,
  inspectChain,
  validateChain,
  getChainStats,
  getSystemStatus,
  simulateAttack,
  recoverChain,
  isAttackSimulationEnabled,
  STATUS_LABELS,
};
