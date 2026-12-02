/* ============================================================
   api.js — API Helper, Token Management & Shared Dashboard UI
   ============================================================ */
const API_BASE = (() => {
  if (typeof window !== 'undefined' && window.__BLOCKID_API_BASE__) {
    return String(window.__BLOCKID_API_BASE__).replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
    return 'http://localhost:5000/api';
  }
  return `${window.location.origin}/api`;
})();

function loginRedirectPath() {
  return window.location.pathname.includes('/pages/') ? '../index.html' : 'index.html';
}

const API = {
  getToken()      { return localStorage.getItem('blockid_token'); },
  setToken(token) { localStorage.setItem('blockid_token', token); },
  removeToken()   { localStorage.removeItem('blockid_token'); localStorage.removeItem('blockid_user'); },
  getUser() {
    const raw = localStorage.getItem('blockid_user');
    if (!raw) return null;
    try { return JSON.parse(raw); }
    catch (e) { localStorage.removeItem('blockid_user'); return null; }
  },
  setUser(user)   { localStorage.setItem('blockid_user', JSON.stringify(user)); },
  isLoggedIn()    { return !!this.getToken(); },

  async request(method, path, body = null, auth = false) {
    const headers = { 'Content-Type': 'application/json' };
    if (auth) {
      const token = this.getToken();
      if (!token) {
        window.location.href = loginRedirectPath();
        throw new Error('Not authenticated');
      }
      headers['Authorization'] = `Bearer ${token}`;
    }

    const opts = { method, headers };
    if (body !== null && body !== undefined) opts.body = JSON.stringify(body);

    const res  = await fetch(`${API_BASE}${path}`, opts);
    const text = await res.text();
    let data = {};
    if (text) {
      try { data = JSON.parse(text); }
      catch (e) { data = { message: res.ok ? 'Unexpected non-JSON response' : `HTTP ${res.status}` }; }
    }

    if (res.status === 401 && auth) {
      this.removeToken();
      window.location.href = loginRedirectPath();
      throw new Error(data.message || 'Session expired, please login again');
    }

    if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
    return data;
  },

  get(path, auth = false)        { return this.request('GET',    path, null, auth); },
  post(path, body, auth = false) { return this.request('POST',   path, body, auth); },
  put(path, body, auth = false)  { return this.request('PUT',    path, body, auth); },
  delete(path, auth = false)     { return this.request('DELETE', path, null, auth); },

  async login(email, password) {
    const data = await this.post('/auth/login', { email, password });
    this.setToken(data.token);
    this.setUser(data.user);
    return data;
  },

  async register(payload) {
    const data = await this.post('/auth/register', payload);
    this.setToken(data.token);
    this.setUser(data.user);
    return data;
  },

  logout() {
    this.removeToken();
    window.location.href = loginRedirectPath();
  },

  requireAuth() {
    if (!this.isLoggedIn()) {
      window.location.href = loginRedirectPath();
      return false;
    }
    return true;
  },
};

const BlockIDUI = {
  STATUS_META: {
    healthy:      { label: 'Healthy',              dot: '🟢', cls: 'status-healthy' },
    under_attack: { label: 'Under Attack',         dot: '🔴', cls: 'status-under-attack' },
    recovering:   { label: 'Recovery in Progress', dot: '🟡', cls: 'status-recovering' },
    restored:     { label: 'Healthy Restored',     dot: '🟢', cls: 'status-restored' },
  },

  esc(s) {
    if (s === null || s === undefined) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  shortHash(h, front = 8, back = 6) {
    if (!h) return '—';
    if (h.length <= front + back + 3) return h;
    return `${h.substring(0, front)}...${h.substring(h.length - back)}`;
  },

  _pollingPaused: false,

  setStatusBadge(status) {
    const badge = document.getElementById('chainStatusBadge');
    if (!badge) return;
    const meta = this.STATUS_META[status] || this.STATUS_META.healthy;
    badge.className = `chain-status ${meta.cls}`;
    badge.dataset.status = status || 'healthy';
    badge.innerHTML = `<span class="status-dot" aria-hidden="true"></span><span class="status-emoji" aria-hidden="true">${meta.dot}</span><span class="status-label">${meta.label}</span>`;
  },

  pauseStatusPolling(paused) {
    this._pollingPaused = !!paused;
  },

  async refreshStatus(onStatusUpdate) {
    try {
      const data = await API.get('/blockchain/status');
      this.setStatusBadge(data.status);
      if (typeof onStatusUpdate === 'function') onStatusUpdate(data);
      return data;
    } catch (e) {
      return null;
    }
  },

  setupLogoutModal() {
    const logoutBtn = document.getElementById('logoutBtn');
    if (!logoutBtn) return;

    let modal = document.getElementById('logoutConfirmModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.className = 'modal-overlay';
      modal.id = 'logoutConfirmModal';
      modal.style.display = 'none';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'logoutModalTitle');
      modal.innerHTML = `
        <div class="modal-box" style="max-width:420px">
          <div class="modal-header">
            <h3 id="logoutModalTitle">Confirm Logout</h3>
            <button type="button" class="modal-close" id="closeLogoutModal" aria-label="Close">✕</button>
          </div>
          <div class="modal-body">
            <p style="color:var(--text-secondary);margin-bottom:20px">Are you sure you want to logout from BlockID? Make sure any unsaved private keys are backed up.</p>
            <div class="modal-actions" style="justify-content:flex-end">
              <button type="button" class="btn-secondary" id="cancelLogoutBtn">Cancel</button>
              <button type="button" class="btn-danger" id="confirmLogoutBtn">⏻ Logout</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const openModal  = () => {
      modal.style.display = 'flex';
      document.getElementById('cancelLogoutBtn')?.focus();
    };
    const closeModal = () => { modal.style.display = 'none'; };

    logoutBtn.addEventListener('click', openModal);
    document.getElementById('closeLogoutModal')?.addEventListener('click', closeModal);
    document.getElementById('cancelLogoutBtn')?.addEventListener('click', closeModal);
    document.getElementById('confirmLogoutBtn')?.addEventListener('click', () => {
      closeModal();
      API.logout();
    });
    modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && modal.style.display === 'flex') closeModal();
    });
  },

  initDashboardShell({ onStatusUpdate } = {}) {
    if (!API.requireAuth()) return false;

    const user = API.getUser();
    if (user) {
      const initials = ((user.firstName || '?')[0] + (user.lastName || '?')[0]).toUpperCase();
      const avatarEl = document.getElementById('userAvatarSm');
      const nameEl   = document.getElementById('userNameSm');
      if (avatarEl) avatarEl.textContent = initials;
      if (nameEl)   nameEl.textContent   = user.username || user.firstName || 'User';
    }

    this.setupLogoutModal();

    /* Mobile navigation drawer */
    const sidebar  = document.querySelector('.sidebar');
    const menuBtn  = document.getElementById('mobileMenuBtn');
    const backdrop = document.getElementById('sidebarBackdrop');
    const closeNav = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('open');
    };
    menuBtn?.addEventListener('click', () => {
      sidebar?.classList.toggle('open');
      backdrop?.classList.toggle('open');
    });
    backdrop?.addEventListener('click', closeNav);
    sidebar?.querySelectorAll('.nav-item').forEach(link => {
      link.addEventListener('click', closeNav);
    });

    /* Initial status check + periodic background monitor */
    this.refreshStatus(onStatusUpdate);
    setInterval(() => {
      if (!this._pollingPaused) {
        this.refreshStatus(onStatusUpdate);
      }
    }, 8000);

    return true;
  },
};
