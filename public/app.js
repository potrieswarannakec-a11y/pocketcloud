const els = {
  hostSubtitle: document.getElementById('hostSubtitle'),
  userBadge: document.getElementById('userBadge'),
  logoutBtn: document.getElementById('logoutBtn'),
  dockerBanner: document.getElementById('dockerBanner'),
  cpuUsage: document.getElementById('cpuUsage'),
  cpuMeta: document.getElementById('cpuMeta'),
  cpuBar: document.getElementById('cpuBar'),
  ramUsage: document.getElementById('ramUsage'),
  ramMeta: document.getElementById('ramMeta'),
  ramBar: document.getElementById('ramBar'),
  pcCount: document.getElementById('pcCount'),
  pcMeta: document.getElementById('pcMeta'),
  connectIp: document.getElementById('connectIp'),
  connectMeta: document.getElementById('connectMeta'),
  pcsGrid: document.getElementById('pcsGrid'),
  emptyState: document.getElementById('emptyState'),
  refreshBtn: document.getElementById('refreshBtn'),
  openModalBtn: document.getElementById('openModalBtn'),
  emptyCreateBtn: document.getElementById('emptyCreateBtn'),
  createModal: document.getElementById('createModal'),
  cancelModalBtn: document.getElementById('cancelModalBtn'),
  createForm: document.getElementById('createForm'),
  pcName: document.getElementById('pcName'),
  pcPreset: document.getElementById('pcPreset'),
  pcCpus: document.getElementById('pcCpus'),
  pcRam: document.getElementById('pcRam'),
  cpusVal: document.getElementById('cpusVal'),
  ramVal: document.getElementById('ramVal'),
  createError: document.getElementById('createError'),
  submitCreateBtn: document.getElementById('submitCreateBtn'),
  toast: document.getElementById('toast')
};

let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    window.location.replace('/login');
    throw new Error('Unauthorized');
  }
  return res;
}

async function loadUser() {
  const res = await fetch('/api/auth/me');
  const data = await res.json();
  if (!data.user) {
    window.location.replace('/login');
    return false;
  }
  els.userBadge.textContent = data.user.name;
  return true;
}

async function fetchStatus() {
  if (document.hidden) return;
  try {
    const res = await apiFetch('/api/status');
    const data = await res.json();

    els.hostSubtitle.textContent = data.hostname;
    els.cpuUsage.textContent = `${data.cpu.usagePercent}%`;
    els.cpuMeta.textContent = `${data.cpu.cores} logical cores`;
    els.cpuBar.style.width = `${data.cpu.usagePercent}%`;

    els.ramUsage.textContent = `${data.memory.usagePercent}%`;
    els.ramMeta.textContent = `${data.memory.usedGb} / ${data.memory.totalGb} GB used`;
    els.ramBar.style.width = `${data.memory.usagePercent}%`;

    els.pcCount.textContent = data.totalPcs;
    els.pcMeta.textContent = `${data.runningPcs} running`;

    els.connectIp.textContent = data.baseUrl.replace(/^https?:\/\//, '');
    els.connectMeta.textContent = data.baseUrl.startsWith('https://')
      ? 'Public HTTPS — no VPN needed on phone'
      : 'Local Wi-Fi — add Cloudflare Tunnel for internet without VPN';

    els.pcCpus.max = Math.max(1, data.cpu.cores);
    els.pcRam.max = Math.max(1, Math.floor(data.memory.totalGb) - 1);

    if (data.docker.running) {
      els.dockerBanner.className = 'notice ok';
      els.dockerBanner.innerHTML = `<span><strong>Docker running</strong> (${escapeHtml(data.docker.version)}) — new workspaces launch isolated Linux desktops with private storage.</span>`;
    } else if (data.docker.installed) {
      els.dockerBanner.className = 'notice warn';
      els.dockerBanner.innerHTML = `<span><strong>Preview mode:</strong> Docker is installed but stopped. Start Docker Desktop to launch real Linux desktops.</span>`;
    } else {
      els.dockerBanner.className = 'notice warn';
      els.dockerBanner.innerHTML = `<span><strong>Preview mode:</strong> Install Docker Desktop on this laptop to launch real isolated Linux desktops.</span><a href="https://www.docker.com/products/docker-desktop/" target="_blank" rel="noopener">Download Docker Desktop</a>`;
    }
  } catch (err) {
    if (err.message !== 'Unauthorized') console.error(err);
  }
}

function renderPcs(pcs) {
  if (!pcs || pcs.length === 0) {
    els.pcsGrid.innerHTML = '';
    els.emptyState.style.display = 'block';
    return;
  }
  els.emptyState.style.display = 'none';

  els.pcsGrid.innerHTML = pcs.map((pc) => {
    const running = pc.status === 'running';
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(pc.clientUrl)}`;
    return `
      <article class="pc-card">
        <div class="pc-head">
          <div>
            <div class="pc-name">${escapeHtml(pc.name)}</div>
            <div class="pc-sub">${escapeHtml(pc.presetLabel || 'Linux Desktop')}</div>
          </div>
          <span class="pill ${running ? 'pill-green' : 'pill-gray'}"><span class="pill-dot"></span>${escapeHtml(pc.status)}</span>
        </div>

        <div class="specs-row">
          <span class="chip">${pc.cpus} vCPU</span>
          <span class="chip">${pc.memoryGb} GB RAM</span>
          <span class="chip">Port ${pc.port}</span>
          <span class="pill pill-green">Private storage</span>
          <span class="pill pill-blue">${pc.mode === 'docker' ? 'Live' : (pc.mode === 'windows' ? 'Windows default' : 'Preview')}</span>
        </div>

        <div class="code-box">
          <div>
            <div class="code-label">Workspace code</div>
            <div class="code-value">${escapeHtml(pc.pairingCode)}</div>
            <div class="code-url" title="${escapeHtml(pc.clientUrl)}">${escapeHtml(pc.clientUrl)}</div>
          </div>
          <img class="qr-img" src="${qrSrc}" alt="QR code" loading="lazy" onerror="this.style.display='none'" />
        </div>

        <div class="pc-actions">
          ${running
            ? `<button class="btn btn-sm" data-action="stop" data-id="${escapeHtml(pc.id)}">Stop</button>`
            : `<button class="btn btn-sm btn-primary" data-action="start" data-id="${escapeHtml(pc.id)}">Start</button>`}
          <a class="btn btn-sm" href="/client?code=${encodeURIComponent(pc.pairingCode)}">Open</a>
          <button class="btn btn-sm" data-action="copy" data-url="${escapeHtml(pc.clientUrl)}">Copy link</button>
          <button class="btn btn-sm btn-danger" data-action="delete" data-id="${escapeHtml(pc.id)}">Delete</button>
        </div>
      </article>
    `;
  }).join('');
}

async function fetchPcs() {
  if (document.hidden) return;
  try {
    const res = await apiFetch('/api/pcs');
    const data = await res.json();
    renderPcs(data.pcs);
  } catch (err) {
    if (err.message !== 'Unauthorized') console.error(err);
  }
}

function openModal() {
  els.createError.textContent = '';
  els.pcName.value = '';
  els.createModal.classList.remove('hidden');
  els.pcName.focus();
}

function closeModal() {
  els.createModal.classList.add('hidden');
}

els.openModalBtn.addEventListener('click', openModal);
els.emptyCreateBtn.addEventListener('click', openModal);
els.cancelModalBtn.addEventListener('click', closeModal);
els.createModal.addEventListener('click', (e) => {
  if (e.target === els.createModal) closeModal();
});

els.pcCpus.addEventListener('input', () => {
  const v = Number(els.pcCpus.value);
  els.cpusVal.textContent = `${v} ${v === 1 ? 'core' : 'cores'}`;
});
els.pcRam.addEventListener('input', () => {
  els.ramVal.textContent = `${els.pcRam.value} GB`;
});

els.refreshBtn.addEventListener('click', () => {
  fetchStatus();
  fetchPcs();
  showToast('Updated');
});

els.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.replace('/login');
});

els.createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.createError.textContent = '';
  els.submitCreateBtn.disabled = true;
  els.submitCreateBtn.textContent = 'Creating…';

  try {
    const res = await apiFetch('/api/pcs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: els.pcName.value.trim(),
        preset: els.pcPreset.value,
        cpus: Number(els.pcCpus.value),
        memoryGb: Number(els.pcRam.value)
      })
    });
    const data = await res.json();
    if (!res.ok) {
      els.createError.textContent = data.details || data.error || 'Could not create workspace.';
      return;
    }
    closeModal();
    showToast(`Created ${data.pc.name} (${data.pc.pairingCode})`);
    await Promise.all([fetchStatus(), fetchPcs()]);
  } catch (err) {
    if (err.message !== 'Unauthorized') els.createError.textContent = err.message;
  } finally {
    els.submitCreateBtn.disabled = false;
    els.submitCreateBtn.textContent = 'Create';
  }
});

els.pcsGrid.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  if (action === 'copy') {
    try {
      await navigator.clipboard.writeText(btn.dataset.url);
      showToast('Link copied');
    } catch {
      showToast(btn.dataset.url);
    }
    return;
  }

  const id = btn.dataset.id;
  if (action === 'delete') {
    if (!confirm('Delete this workspace and its private storage?')) return;
    btn.disabled = true;
    await apiFetch(`/api/pcs/${id}`, { method: 'DELETE' });
    showToast('Workspace deleted');
    await Promise.all([fetchStatus(), fetchPcs()]);
    return;
  }

  if (action === 'start' || action === 'stop') {
    btn.disabled = true;
    await apiFetch(`/api/pcs/${id}/${action}`, { method: 'POST' });
    showToast(action === 'start' ? 'Workspace started' : 'Workspace stopped');
    await Promise.all([fetchStatus(), fetchPcs()]);
  }
});

(async () => {
  const ok = await loadUser();
  if (!ok) return;
  fetchStatus();
  fetchPcs();
  // Relaxed polling interval to keep host and mobile devices cool
  setInterval(fetchStatus, 6000);
  setInterval(fetchPcs, 12000);
})();
