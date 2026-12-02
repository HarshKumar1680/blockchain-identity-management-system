/* ============================================================
   server.js — Express Entry Point (All 3 Phases + Integrity/Recovery)
   ============================================================ */
require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const mongoose = require('mongoose');
const path     = require('path');
const { createGenesisBlock, getChainStats } = require('./utils/blockchain');

const app = express();

/* ---- Startup Security Checks ---- */
if (!process.env.JWT_SECRET) {
  console.error('✗ FATAL: JWT_SECRET environment variable is required');
  process.exit(1);
}
if (
  process.env.NODE_ENV === 'production' &&
  process.env.JWT_SECRET === 'blockid_super_secret_jwt_key_change_in_production'
) {
  console.warn('⚠ WARNING: Using default placeholder JWT_SECRET in production. Replace it immediately!');
}

/* ---- Hardening & Middleware ---- */
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.set('query parser', 'simple');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins.length > 0 ? allowedOrigins : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

/* ---- Frontend Static Files ---- */
const frontendPath = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendPath));

/* ---- Routes ---- */
app.use('/api/auth',       require('./routes/auth'));
app.use('/api/user',       require('./routes/user'));
app.use('/api/blockchain', require('./routes/blockchain'));
app.use('/api/documents',  require('./routes/documents'));
app.use('/api/access',     require('./routes/access'));
app.use('/api/keypairs',   require('./routes/keypairs'));

/* ---- API Health Check ---- */
app.get('/api/health', async (req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  if (!dbConnected) {
    return res.status(503).json({
      status: 'degraded',
      version: '3.0.0',
      dbConnected: false,
    });
  }
  try {
    const stats = await getChainStats();
    res.json({
      status: 'BlockID API running',
      version: '3.0.0',
      dbConnected: true,
      chainStatus: stats.status,
      isValid: stats.isValid,
      totalBlocks: stats.totalBlocks,
    });
  } catch (err) {
    res.status(500).json({ status: 'error', version: '3.0.0', dbConnected: true });
  }
});

/* ---- API 404 JSON Handler ---- */
app.use('/api/*', (req, res) => {
  res.status(404).json({ message: 'API endpoint not found' });
});

/* ---- Global Error Handler ---- */
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Invalid JSON request body' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request payload too large' });
  }
  console.error(err.stack || err);
  res.status(err.status || 500).json({ message: 'Internal server error' });
});

/* ---- Connect DB & Start ---- */
const PORT        = parseInt(process.env.PORT, 10) || 5000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/blockid';

let server;

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('✓ MongoDB connected');
    await createGenesisBlock();
    server = app.listen(PORT, () => {
      console.log(`✓ BlockID server running on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('✗ MongoDB connection failed:', err.message);
    process.exit(1);
  });

function shutdown(signal) {
  console.log(`\nReceived ${signal}, shutting down gracefully...`);
  const closeDb = () => mongoose.connection.close(false).then(() => process.exit(0)).catch(() => process.exit(1));
  if (server) {
    server.close(closeDb);
  } else {
    closeDb();
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
