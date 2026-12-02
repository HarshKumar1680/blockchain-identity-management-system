# BlockID – Blockchain-based Secure Identity Management

BlockID is a blockchain-based secure identity management system that provides decentralized identity creation, tamper-proof document verification, cryptographic key management, consent-based access control, and automated blockchain attack detection and recovery.

The project is designed to address centralized identity risks such as single points of failure, silent data tampering, and lack of auditability.

---

## Features

* Decentralized Identifier (`did:blockid:...`) generation
* Proof-of-Work SHA-256 blockchain with Genesis initialization and integrity validation
* Client-side SHA-256 document hashing, blockchain anchoring, and verification
* Web Crypto API RSA-PSS (2048-bit) and ECDSA (P-256) key generation, signing, and verification (private keys never leave the browser)
* Consent-based user-to-user access grants with expiry and immutable audit log
* Attack simulation (`tamper_data`, `break_link`, `fake_block`), automated tampering detection, and verified snapshot recovery with live status transitions (`Healthy` → `Under Attack` → `Recovery in Progress` → `Healthy Restored`)
* JWT-based authentication and bcrypt password hashing
* MongoDB off-chain storage with verified `ChainSnapshot` backups

---

## Tech Stack

* **Frontend:** HTML, CSS, Vanilla JavaScript, Web Crypto API
* **Backend:** Node.js (`>=18`), Express.js, Mongoose, JWT, bcryptjs
* **Database:** MongoDB

---

## System Architecture

```text
Client Browser (Same-Origin Static UI + Web Crypto)
      ↓
Express.js API Server (backend/server.js)
      ↓
Authentication Middleware (JWT) & Input Validation
      ↓
Blockchain Engine (PoW, Canonical Hashing, Snapshot Recovery)
      ↓
MongoDB (Users, Documents, Grants, KeyPairs, Blocks, ChainSnapshots, SystemState)
```

---

## Installation & Local Setup

### 1. Clone Repository

```bash
git clone https://github.com/HarshKumar1680/blockchain-identity-management-system.git
cd blockchain-identity-management-system/backend
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Setup Environment Variables

Copy `backend/.env.example` to `backend/.env` and configure your values:

```env
PORT=5000
MONGODB_URI=mongodb://localhost:27017/blockid
JWT_SECRET=replace_with_a_strong_random_secret_at_least_32_chars
MINING_DIFFICULTY=3
ENABLE_ATTACK_SIMULATION=true
AUTH_RATE_LIMIT_MAX=20
ATTACK_SIM_RATE_LIMIT_MAX=10
CORS_ORIGIN=
```

### 4. Start Server

```bash
npm start
```

Open `http://localhost:5000` in your browser. Express serves both the frontend UI and `/api/*` endpoints from the same origin.

---

## Deployment Notes (Same-Origin Express)

When deploying to Render, Railway, or a VPS:
1. Set the service root directory to `backend` (or run `npm --prefix backend install` and `npm --prefix backend start`).
2. Configure environment variables (`MONGODB_URI`, `JWT_SECRET`, `MINING_DIFFICULTY`, `ENABLE_ATTACK_SIMULATION=false` for production, and optionally `PORT`, `AUTH_RATE_LIMIT_MAX`, `ATTACK_SIM_RATE_LIMIT_MAX`, and `CORS_ORIGIN`).
3. Ensure `JWT_SECRET` is a strong random secret in production.
4. Rate limiting is enabled on `/api/auth/login`, `/api/auth/register`, and `/api/blockchain/simulate-attack`.
5. Frontend API calls resolve relative to `window.location.origin` (`/api`), so no hardcoded domain changes are required.

---

## Author

Harsh Kumar

## License

This project is developed for educational and research purposes.
