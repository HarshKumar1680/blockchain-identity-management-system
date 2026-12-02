/* ============================================================
   dashboard.js — Overview, Identity, Blockchain,
   Attack Detection & Recovery Workflow
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  const esc       = BlockIDUI.esc;
  const shortHash = BlockIDUI.shortHash;

  const sections = {
    overview:   document.getElementById('section-overview'),
    identity:   document.getElementById('section-identity'),
    blockchain: document.getElementById('section-blockchain'),
  };
  const headings = {
    overview:   ['Overview',    'Welcome to your BlockID dashboard'],
    identity:   ['My Identity', 'Your decentralized identity record'],
    blockchain: ['Blockchain',  'Inspect every block on your chain'],
  };

  let lastSystemStatus = null;
  let activeSection    = 'overview';
  let recoveryRunning  = false;

  if (!BlockIDUI.initDashboardShell({ onStatusUpdate: renderSecurityStatus })) return;

  function showSection(name) {
    activeSection = name;
    Object.keys(sections).forEach(k => {
      if (sections[k]) sections[k].style.display = k === name ? 'block' : 'none';
    });
    document.querySelectorAll('.nav-item[data-section]').forEach(el => {
      el.classList.toggle('active', el.dataset.section === name);
    });
    const [h, sub] = headings[name] || ['', ''];
    document.getElementById('pageHeading').textContent  = h;
    document.getElementById('pageSubtitle').textContent = sub;
  }

  document.querySelectorAll('.nav-item[data-section]').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      const sec = item.dataset.section;
      showSection(sec);
      if (sec === 'overview')   loadOverview();
      if (sec === 'identity')   loadIdentityFull();
      if (sec === 'blockchain') loadBlockchain();
    });
  });
  document.getElementById('viewChainLink')?.addEventListener('click', e => {
    e.preventDefault();
    showSection('blockchain');
    loadBlockchain();
  });

  const hash  = window.location.hash.replace('#', '') || 'overview';
  const start = ['overview', 'identity', 'blockchain'].includes(hash) ? hash : 'overview';
  showSection(start);
  if (start === 'identity')   loadIdentityFull();
  if (start === 'blockchain') loadBlockchain();

  /* ---- Security Status & Transitions ---- */
  function renderSecurityStatus(sys) {
    if (!sys) return;
    lastSystemStatus = sys;
    const status = sys.status || 'healthy';
    const meta   = BlockIDUI.STATUS_META[status] || BlockIDUI.STATUS_META.healthy;

    BlockIDUI.setStatusBadge(status);

    /* Update 4th Dashboard Stat Card */
    const chainValidEl = document.getElementById('chainValid');
    if (chainValidEl) {
      if (status === 'under_attack') {
        chainValidEl.textContent = '✗ Under Attack';
        chainValidEl.style.color = 'var(--red)';
      } else if (status === 'recovering') {
        chainValidEl.textContent = '⟳ Recovery in Progress';
        chainValidEl.style.color = 'var(--yellow)';
      } else if (status === 'restored') {
        chainValidEl.textContent = '✓ Healthy Restored';
        chainValidEl.style.color = 'var(--green)';
      } else {
        chainValidEl.textContent = '✓ Healthy';
        chainValidEl.style.color = 'var(--green)';
      }
    }

    if (typeof sys.totalBlocks === 'number') {
      document.getElementById('totalBlocks').textContent = sys.totalBlocks;
    }
    if (typeof sys.totalIdentities === 'number') {
      document.getElementById('totalIdentities').textContent = sys.totalIdentities;
    }

    /* Update Security Panel */
    const panel      = document.getElementById('securityPanel');
    const pill       = document.getElementById('securityStatePill');
    const stateText  = document.getElementById('secCurrentState');
    const compCount  = document.getElementById('secCompromisedCount');
    const lastCheck  = document.getElementById('secLastChecked');
    const banner     = document.getElementById('securityAlertBanner');
    const simBtn     = document.getElementById('simulateAttackBtn');
    const scanBtn    = document.getElementById('scanChainBtn');
    const recBtn     = document.getElementById('recoverChainBtn');
    const chainRec   = document.getElementById('chainRecoverBtn');

    panel?.classList.remove('is-under-attack', 'is-recovering', 'is-restored');
    if (status === 'under_attack') panel?.classList.add('is-under-attack');
    if (status === 'recovering')   panel?.classList.add('is-recovering');
    if (status === 'restored')     panel?.classList.add('is-restored');

    if (pill) {
      pill.className = `badge ${
        status === 'under_attack' ? 'badge-red' :
        status === 'recovering'   ? 'badge-yellow' : 'badge-green'
      }`;
      pill.textContent = `${meta.dot} ${meta.label}`;
    }

    if (stateText) stateText.textContent = `${meta.dot} ${meta.label}`;
    const compromised = sys.compromisedBlocks || [];
    if (compCount) compCount.textContent = String(compromised.length);
    if (lastCheck) {
      lastCheck.textContent = sys.lastCheckedAt ? new Date(sys.lastCheckedAt).toLocaleTimeString() : '—';
    }

    if (banner) {
      if (status === 'under_attack') {
        const list = compromised
          .map(b => `Block #${b.index} (${esc(b.reason)})`)
          .join(', ') || 'Integrity violation detected';
        banner.className = 'security-alert alert-danger';
        banner.innerHTML = `<strong>⚠ Security Alert — Attack Detected:</strong> ${list}. New block writes are paused until recovery completes.`;
        banner.style.display = 'block';
      } else if (status === 'recovering') {
        banner.className = 'security-alert alert-warn';
        banner.innerHTML = `<strong>⟳ Recovery in Progress:</strong> Isolating tampered blocks, restoring from verified snapshots, and re-validating chain integrity...`;
        banner.style.display = 'block';
      } else if (status === 'restored') {
        const when = sys.lastRecoveredAt ? new Date(sys.lastRecoveredAt).toLocaleTimeString() : 'just now';
        banner.className = 'security-alert alert-success';
        banner.innerHTML = `<strong>✓ Healthy Restored:</strong> Chain integrity successfully restored and verified at ${esc(when)}.`;
        banner.style.display = 'block';
      } else {
        banner.style.display = 'none';
      }
    }

    const busy = recoveryRunning || status === 'recovering';
    const simAllowed = sys.attackSimulationEnabled !== false;
    const attackSelect = document.getElementById('attackTypeSelect');
    const simNotice    = document.getElementById('securitySimNotice');
    if (attackSelect) {
      attackSelect.style.display = simAllowed ? '' : 'none';
      attackSelect.disabled = busy || !simAllowed;
    }
    if (simBtn) {
      simBtn.style.display = simAllowed ? '' : 'none';
      simBtn.disabled = busy || !simAllowed || status === 'under_attack';
    }
    if (simNotice) simNotice.style.display = simAllowed ? 'none' : 'block';
    if (scanBtn) scanBtn.disabled = busy;
    if (recBtn)  recBtn.disabled  = busy || status !== 'under_attack';
    if (chainRec) {
      chainRec.style.display = status === 'under_attack' ? 'inline-flex' : 'none';
      chainRec.disabled = busy;
    }

    renderSecurityEvents(sys.events || []);
  }

  function renderSecurityEvents(events) {
    const listEl = document.getElementById('securityEventsList');
    if (!listEl) return;
    if (!events.length) {
      listEl.innerHTML = '<div class="security-event-row"><span class="event-msg text-muted">No security events recorded yet.</span></div>';
      return;
    }
    listEl.innerHTML = events.map(ev => `
      <div class="security-event-row">
        <span class="event-badge ev-${esc(ev.status || 'healthy')}">${esc((ev.type || ev.status || 'event').replace(/_/g, ' '))}</span>
        <span class="event-msg">${esc(ev.message)}</span>
        <span class="event-time">${ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : ''}</span>
      </div>
    `).join('');
  }

  /* ---- Attack Simulation, Scan & Recovery Actions ---- */
  document.getElementById('simulateAttackBtn')?.addEventListener('click', async () => {
    const attackType = document.getElementById('attackTypeSelect')?.value || 'tamper_data';
    const simBtn     = document.getElementById('simulateAttackBtn');
    const banner     = document.getElementById('securityAlertBanner');
    if (simBtn) simBtn.disabled = true;
    try {
      const r = await API.post('/blockchain/simulate-attack', { attackType }, true);
      if (r.system) renderSecurityStatus(r.system);
      await loadOverview();
      if (activeSection === 'blockchain') await loadBlockchain();
    } catch (err) {
      if (banner) {
        banner.className = 'security-alert alert-danger';
        banner.textContent = err.message || 'Attack simulation failed';
        banner.style.display = 'block';
      }
      if (simBtn) simBtn.disabled = false;
    }
  });

  document.getElementById('scanChainBtn')?.addEventListener('click', async () => {
    const scanBtn = document.getElementById('scanChainBtn');
    const banner  = document.getElementById('securityAlertBanner');
    if (scanBtn) scanBtn.disabled = true;
    try {
      const r = await API.post('/blockchain/scan', {}, true);
      if (r.system) renderSecurityStatus(r.system);
      await loadOverview();
      if (activeSection === 'blockchain') await loadBlockchain();
    } catch (err) {
      if (banner) {
        banner.className = 'security-alert alert-danger';
        banner.textContent = err.message || 'Integrity scan failed';
        banner.style.display = 'block';
      }
    } finally {
      if (scanBtn) scanBtn.disabled = false;
    }
  });

  async function triggerRecovery() {
    if (recoveryRunning) return;
    recoveryRunning = true;
    BlockIDUI.pauseStatusPolling(true);

    /* Immediately transition UI to Recovery in Progress */
    renderSecurityStatus({
      ...(lastSystemStatus || {}),
      status: 'recovering',
      label:  'Recovery in Progress',
      lastCheckedAt: new Date().toISOString(),
    });

    try {
      const r = await API.post('/blockchain/recover', {}, true);
      recoveryRunning = false;
      BlockIDUI.pauseStatusPolling(false);
      if (r.system) renderSecurityStatus(r.system);
      await loadOverview();
      if (activeSection === 'blockchain') await loadBlockchain();
    } catch (err) {
      recoveryRunning = false;
      BlockIDUI.pauseStatusPolling(false);
      const banner = document.getElementById('securityAlertBanner');
      if (banner) {
        banner.className = 'security-alert alert-danger';
        banner.textContent = err.message || 'Recovery failed';
        banner.style.display = 'block';
      }
      await BlockIDUI.refreshStatus(renderSecurityStatus);
    }
  }

  document.getElementById('recoverChainBtn')?.addEventListener('click', triggerRecovery);
  document.getElementById('chainRecoverBtn')?.addEventListener('click', triggerRecovery);

  /* ---- Overview ---- */
  async function loadOverview() {
    try {
      const statusData = await API.get('/blockchain/status');
      renderSecurityStatus(statusData);

      try {
        const dr = await API.get('/documents', true);
        document.getElementById('totalDocuments').textContent = (dr.documents || []).filter(d => d.status === 'active').length;
      } catch (e) {
        document.getElementById('totalDocuments').textContent = '0';
      }

      const { user } = await API.get('/user/me', true);
      document.getElementById('identityMini').innerHTML = `
        <div class="identity-mini-info">
          <div class="id-row"><span class="id-label">Name</span><span class="id-value">${esc(user.firstName)} ${esc(user.lastName)}</span></div>
          <div class="id-row"><span class="id-label">Username</span><span class="id-value">@${esc(user.username)}</span></div>
          <div class="id-row"><span class="id-label">DID</span><span class="id-value mono">${esc(user.did || '—')}</span></div>
          <div class="id-row"><span class="id-label">Status</span><span class="id-value"><span class="badge badge-green">Active</span></span></div>
        </div>`;

      const chain = await API.get('/blockchain/chain');
      if (chain.blocks?.length) {
        const b = chain.blocks[chain.blocks.length - 1];
        document.getElementById('latestBlock').innerHTML = `
          <div class="latest-block-info">
            <div class="block-info-row"><span class="block-info-label">Block #</span><span class="block-info-value">${b.index}</span></div>
            <div class="block-info-row"><span class="block-info-label">Type</span><span class="block-info-value">${blockTypeLabel(b.data?.type)}</span></div>
            <div class="block-info-row"><span class="block-info-label">Hash</span><span class="block-info-value">${shortHash(b.hash)}</span></div>
            <div class="block-info-row"><span class="block-info-label">Nonce</span><span class="block-info-value">${b.nonce}</span></div>
            <div class="block-info-row"><span class="block-info-label">Time</span><span class="block-info-value">${new Date(b.timestamp).toLocaleTimeString()}</span></div>
          </div>`;
      }
    } catch (err) {
      console.error('Overview error:', err);
    }
  }

  /* ---- Identity Full ---- */
  async function loadIdentityFull() {
    const el = document.getElementById('identityCardFull');
    el.innerHTML = '<div class="loading-spinner"></div>';
    try {
      const { user } = await API.get('/user/me', true);
      const initials = ((user.firstName || '?')[0] + (user.lastName || '?')[0]).toUpperCase();
      let keyInfo = '—';
      try {
        const kr = await API.get('/keypairs/active', true);
        keyInfo = kr.keyPair ? `${kr.keyPair.algorithm} — ${kr.keyPair.label}` : 'None';
      } catch (e) {}
      el.innerHTML = `
        <div class="identity-header">
          <div class="identity-avatar">${esc(initials)}</div>
          <div class="identity-name-block">
            <h2>${esc(user.firstName)} ${esc(user.lastName)}</h2>
            <div class="identity-did">${esc(user.did || 'No DID found')}</div>
          </div>
          <div style="margin-left:auto"><span class="badge badge-green">✓ Verified</span></div>
        </div>
        <div class="identity-grid">
          <div class="identity-field"><div class="field-label">Username</div><div class="field-value">@${esc(user.username)}</div></div>
          <div class="identity-field"><div class="field-label">Email</div><div class="field-value">${esc(user.email)}</div></div>
          <div class="identity-field"><div class="field-label">Block Hash</div><div class="field-value mono">${shortHash(user.blockHash)}</div></div>
          <div class="identity-field"><div class="field-label">Block Height</div><div class="field-value">${user.blockIndex ?? '—'}</div></div>
          <div class="identity-field"><div class="field-label">Active Key</div><div class="field-value">${esc(keyInfo)}</div></div>
          <div class="identity-field"><div class="field-label">Member Since</div><div class="field-value">${new Date(user.createdAt).toLocaleDateString('en-US',{year:'numeric',month:'short',day:'numeric'})}</div></div>
        </div>
        <div style="margin-top:16px">
          <div class="field-label" style="margin-bottom:8px">Decentralized Identifier (DID)</div>
          <div style="background:var(--bg-secondary);border:1px solid var(--border);border-radius:var(--radius);padding:12px 16px;font-family:var(--font-mono);font-size:0.82rem;color:var(--accent);word-break:break-all;">${esc(user.did || '—')}</div>
        </div>
        <div style="margin-top:16px;display:flex;gap:12px;flex-wrap:wrap">
          <a href="documents.html"      class="btn-secondary">◧ Documents</a>
          <a href="access-control.html" class="btn-secondary">◈ Access Control</a>
          <a href="keypairs.html"       class="btn-secondary">⬡ Key Pairs</a>
        </div>`;
    } catch (err) {
      el.innerHTML = `<p style="color:var(--red);padding:20px">Failed: ${esc(err.message)}</p>`;
    }
  }

  /* ---- Blockchain ---- */
  async function loadBlockchain() {
    const listEl = document.getElementById('blocksList');
    const infoEl = document.getElementById('chainInfo');
    listEl.innerHTML = '<div class="loading-spinner"></div>';
    try {
      const { blocks, compromisedIndices = [], isValid } = await API.get('/blockchain/chain');
      const compromisedSet = new Set(compromisedIndices);
      infoEl.innerHTML = isValid
        ? `${blocks.length} block${blocks.length !== 1 ? 's' : ''} in chain`
        : `<span style="color:var(--red)">${blocks.length} blocks — ${compromisedIndices.length} compromised!</span>`;

      if (!blocks?.length) {
        listEl.innerHTML = '<p style="color:var(--text-muted);padding:20px">No blocks found.</p>';
        return;
      }
      listEl.innerHTML = '';
      [...blocks].reverse().forEach(block => {
        const isCompromised = compromisedSet.has(block.index);
        const item = document.createElement('div');
        item.className = `block-item ${block.index === 0 ? 'genesis' : ''} ${isCompromised ? 'compromised' : ''}`;
        item.innerHTML = `
          <div><div class="block-index">#${block.index}</div><div class="block-index-label">${isCompromised ? 'Compromised' : blockTypeLabel(block.data?.type)}</div></div>
          <div><div class="block-hash-label">Hash</div><div class="block-hash-short">${shortHash(block.hash)}</div></div>
          <div class="block-data-preview">${esc(blockPreview(block.data))}</div>
          <div class="block-time">${new Date(block.timestamp).toLocaleTimeString()}</div>
          <div class="block-arrow">›</div>`;
        item.addEventListener('click', () => openBlockModal(block, isCompromised));
        listEl.appendChild(item);
      });
    } catch (err) {
      listEl.innerHTML = `<p style="color:var(--red);padding:20px">Failed: ${esc(err.message)}</p>`;
    }
  }

  document.getElementById('validateChainBtn')?.addEventListener('click', async () => {
    const infoEl = document.getElementById('chainInfo');
    try {
      const r = await API.get('/blockchain/verify');
      await BlockIDUI.refreshStatus(renderSecurityStatus);
      await loadBlockchain();
      infoEl.innerHTML = `<span style="color:${r.isValid ? 'var(--green)' : 'var(--red)'}">${r.isValid ? '✓ Chain valid' : '✗ Chain compromised!'}</span>`;
    } catch (err) {
      infoEl.innerHTML = `<span style="color:var(--red)">Validation failed: ${esc(err.message)}</span>`;
    }
  });

  function openBlockModal(block, isCompromised = false) {
    document.getElementById('modalBlockTitle').textContent = `Block #${block.index}${isCompromised ? ' (Compromised)' : ''}`;
    document.getElementById('modalBlockBody').innerHTML = `
      <div class="block-detail-grid">
        <div class="detail-row"><span class="detail-label">Index</span><span class="detail-value">${block.index}</span></div>
        <div class="detail-row"><span class="detail-label">Type</span><span class="detail-value">${esc(block.data?.type || 'unknown')}</span></div>
        <div class="detail-row"><span class="detail-label">Hash</span><span class="detail-value mono">${esc(block.hash)}</span></div>
        <div class="detail-row"><span class="detail-label">Previous Hash</span><span class="detail-value mono">${esc(block.previousHash || '0000000000000000')}</span></div>
        <div class="detail-row"><span class="detail-label">Nonce</span><span class="detail-value">${block.nonce}</span></div>
        <div class="detail-row"><span class="detail-label">Timestamp</span><span class="detail-value">${new Date(block.timestamp).toLocaleString()}</span></div>
        <div class="detail-row"><span class="detail-label">Data</span><span class="detail-value mono" style="font-size:0.72rem;white-space:pre-wrap">${esc(JSON.stringify(block.data, null, 2))}</span></div>
      </div>`;
    document.getElementById('blockModal').style.display = 'flex';
  }
  document.getElementById('closeBlockModal')?.addEventListener('click', () => { document.getElementById('blockModal').style.display = 'none'; });
  document.getElementById('blockModal')?.addEventListener('click', e => { if (e.target.id === 'blockModal') e.target.style.display = 'none'; });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('blockModal')?.style.display === 'flex') {
      document.getElementById('blockModal').style.display = 'none';
    }
  });

  function blockTypeLabel(type) {
    const map = {
      identity_registration: 'Identity',
      document_upload:       'Document',
      document_revocation:   'Revoked',
      access_granted:        'Access',
      access_revoked:        'Revoked',
      keypair_generated:     'Key Pair',
      chain_recovery:        'Recovery',
      unauthorized_injection:'Rogue',
      genesis:               'Genesis',
    };
    return map[type] || 'Block';
  }

  function blockPreview(data) {
    if (!data) return 'No data';
    if (data.type === 'identity_registration') return `@${data.username || ''}`;
    if (data.type === 'document_upload')       return `Doc: ${data.docName || ''}`;
    if (data.type === 'document_revocation')   return `Revoked: ${data.docName || ''}`;
    if (data.type === 'access_granted')        return `→ ${data.granteeUsername || ''}`;
    if (data.type === 'access_revoked')        return `Revoked: ${data.granteeUsername || ''}`;
    if (data.type === 'keypair_generated')     return `Key: ${data.label || ''}`;
    if (data.type === 'chain_recovery')        return `Recovered (${data.restoredFromHeight + 1} blocks)`;
    if (data.type === 'unauthorized_injection') return 'Forged Block';
    return JSON.stringify(data).substring(0, 40);
  }

  loadOverview();
});
