const clientHome = document.getElementById('clientHome');
const clientUserName = document.getElementById('clientUserName');
const adminLink = document.getElementById('adminLink');
const clientLogoutBtn = document.getElementById('clientLogoutBtn');
const installAppBtn = document.getElementById('installAppBtn');
const pairForm = document.getElementById('pairForm');
const codeInput = document.getElementById('codeInput');
const connectBtn = document.getElementById('connectBtn');
const pairError = document.getElementById('pairError');
const myPcsGrid = document.getElementById('myPcsGrid');
const myEmpty = document.getElementById('myEmpty');

const sessionShell = document.getElementById('sessionShell');
const sessionName = document.getElementById('sessionName');
const sessionStatus = document.getElementById('sessionStatus');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const disconnectBtn = document.getElementById('disconnectBtn');
const desktopFrame = document.getElementById('desktopFrame');
const previewWrap = document.getElementById('previewWrap');
const previewSubtitle = document.getElementById('previewSubtitle');
const assignedSpecs = document.getElementById('assignedSpecs');
const assignedOs = document.getElementById('assignedOs');
const liveCpu = document.getElementById('liveCpu');
const liveCpuBar = document.getElementById('liveCpuBar');
const liveRam = document.getElementById('liveRam');
const liveRamBar = document.getElementById('liveRamBar');

let statsTimer = null;
let myPcs = [];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function initClient() {
  const res = await fetch('/api/auth/me');
  const data = await res.json();
  if (!data.user) {
    window.location.replace('/login?next=' + encodeURIComponent(window.location.pathname + window.location.search));
    return;
  }
  clientUserName.textContent = data.user.name;
  if (data.user.role === 'admin') {
    adminLink.style.display = 'inline-flex';
  }
  await loadMyPcs();

  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (code) {
    codeInput.value = code.toUpperCase();
    pairWithCode(code.toUpperCase());
  }
}

async function loadMyPcs() {
  const res = await fetch('/api/pcs');
  if (res.status === 401) return window.location.replace('/login');
  const data = await res.json();
  myPcs = data.pcs || [];

  if (myPcs.length === 0) {
    myPcsGrid.innerHTML = '';
    myEmpty.style.display = 'block';
    return;
  }
  myEmpty.style.display = 'none';
  myPcsGrid.innerHTML = myPcs.map((pc) => {
    const running = pc.status === 'running';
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
          <span class="pill pill-green">Private storage</span>
        </div>
        <div class="pc-actions">
          <button class="btn btn-primary btn-sm" data-open-id="${escapeHtml(pc.id)}">Open workspace</button>
        </div>
      </article>
    `;
  }).join('');
}

myPcsGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-open-id]');
  if (!btn) return;
  const pc = myPcs.find((p) => p.id === btn.dataset.openId);
  if (pc) openSession(pc);
});

function startCoolTelemetry() {
  async function tick() {
    if (document.hidden) return; // pause when screen off/backgrounded to keep phone cool
    try {
      const res = await fetch('/api/status');
      if (!res.ok) return;
      const data = await res.json();
      liveCpu.textContent = `${data.cpu.usagePercent}%`;
      liveCpuBar.style.width = `${data.cpu.usagePercent}%`;
      liveRam.textContent = `${data.memory.usagePercent}%`;
      liveRamBar.style.width = `${data.memory.usagePercent}%`;
    } catch {
      sessionStatus.textContent = 'Offline';
      sessionStatus.className = 'pill pill-gray';
    }
  }
  tick();
  clearInterval(statsTimer);
  // 8-second gentle polling keeps battery usage and phone temperature low
  statsTimer = setInterval(tick, 8000);
}

function openSession(pc) {
  clientHome.style.display = 'none';
  sessionShell.classList.remove('hidden');
  sessionName.textContent = pc.name;
  sessionStatus.innerHTML = `<span class="pill-dot"></span>${pc.status === 'running' ? 'Connected' : 'Stopped'}`;
  sessionStatus.className = pc.status === 'running' ? 'pill pill-green' : 'pill pill-gray';

  if (pc.mode === 'docker' && pc.status === 'running') {
    previewWrap.style.display = 'none';
    desktopFrame.style.display = 'block';
    desktopFrame.src = `http://${window.location.hostname}:${pc.port}`;
  } else {
    desktopFrame.style.display = 'none';
    desktopFrame.src = 'about:blank';
    previewWrap.style.display = 'flex';
    previewSubtitle.textContent = pc.status === 'stopped'
      ? 'This workspace is stopped on the host.'
      : 'Connected in low-power mode so your phone stays cool.';
    assignedSpecs.textContent = `${pc.cpus} vCPU · ${pc.memoryGb} GB`;
    assignedOs.textContent = pc.presetLabel || 'Windows Desktop (Default)';
    startCoolTelemetry();
  }
}

async function pairWithCode(code) {
  pairError.textContent = '';
  connectBtn.disabled = true;
  connectBtn.textContent = 'Connecting…';
  try {
    const res = await fetch('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    const data = await res.json();
    if (!res.ok) {
      pairError.textContent = data.error || 'Could not connect.';
      return;
    }
    await loadMyPcs();
    openSession(data.pc);
  } catch {
    pairError.textContent = 'Unable to reach host server.';
  } finally {
    connectBtn.disabled = false;
    connectBtn.textContent = 'Connect';
  }
}

pairForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const code = codeInput.value.trim().toUpperCase();
  if (code.length !== 6) {
    pairError.textContent = 'Enter a valid 6-character code.';
    return;
  }
  pairWithCode(code);
});

disconnectBtn.addEventListener('click', () => {
  clearInterval(statsTimer);
  desktopFrame.src = 'about:blank';
  sessionShell.classList.add('hidden');
  clientHome.style.display = 'block';
});

fullscreenBtn.addEventListener('click', () => {
  if (!document.fullscreenElement) {
    sessionShell.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
});

clientLogoutBtn.addEventListener('click', async () => {
  clearInterval(statsTimer);
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.replace('/login');
});

// PWA install button
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installAppBtn.style.display = 'inline-flex';
});
installAppBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installAppBtn.style.display = 'none';
});

initClient();
