const STORAGE_KEY = 'pocketcloud_saved_hosts_v1';
const connectForm = document.getElementById('connectForm');
const hostInput = document.getElementById('hostInput');
const codeInput = document.getElementById('codeInput');
const statusBox = document.getElementById('statusBox');
const savedSection = document.getElementById('savedSection');
const savedList = document.getElementById('savedList');
const installBtn = document.getElementById('installBtn');

function normalizeHostUrl(raw) {
  let value = String(raw || '').trim();
  if (!value || /\s/.test(value)) return null;
  if (!/^https?:\/\//i.test(value)) {
    const looksLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(value);
    value = (looksLocal ? 'http://' : 'https://') + value;
  }
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname;
    if (!host) return null;
    const isIpv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) && host.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
    const isIpv6 = host.startsWith('[') && host.endsWith(']');
    const isLocalhost = host === 'localhost';
    const isDomain = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(host);
    if (!isLocalhost && !isIpv4 && !isIpv6 && !isDomain) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function showNotice(kind, text) {
  statusBox.className = `notice ${kind}`;
  statusBox.style.display = 'block';
  statusBox.textContent = text;
}

function loadSavedHosts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHost(origin) {
  const list = loadSavedHosts().filter((item) => item !== origin);
  list.unshift(origin);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 5)));
}

function removeHost(origin) {
  const list = loadSavedHosts().filter((item) => item !== origin);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  renderSavedHosts();
}

function renderSavedHosts() {
  const list = loadSavedHosts();
  if (list.length === 0) {
    savedSection.style.display = 'none';
    savedList.innerHTML = '';
    return;
  }
  savedSection.style.display = 'block';
  savedList.innerHTML = '';
  for (const origin of list) {
    const row = document.createElement('div');
    row.className = 'saved-row';

    const span = document.createElement('span');
    span.className = 'saved-url';
    span.textContent = origin;

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';

    const openLink = document.createElement('a');
    openLink.className = 'btn btn-primary btn-sm';
    openLink.href = `${origin}/login`;
    openLink.textContent = 'Open';

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-text';
    delBtn.type = 'button';
    delBtn.textContent = 'Remove';
    delBtn.addEventListener('click', () => removeHost(origin));

    actions.appendChild(openLink);
    actions.appendChild(delBtn);
    row.appendChild(span);
    row.appendChild(actions);
    savedList.appendChild(row);
  }
}

codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 6);
});

connectForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const origin = normalizeHostUrl(hostInput.value);
  if (!origin) {
    showNotice('err', 'Please enter a valid host address, such as https://cloud.example.com or http://10.15.50.200:8080.');
    return;
  }
  saveHost(origin);
  renderSavedHosts();

  const code = codeInput.value.trim().toUpperCase();
  const target = code.length === 6
    ? `${origin}/client?code=${encodeURIComponent(code)}`
    : `${origin}/login`;

  showNotice('ok', `Opening ${target}…`);
  window.location.href = target;
});

// Copy code snippets cleanly
document.querySelectorAll('button[data-copy-target]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const el = document.getElementById(btn.dataset.copyTarget);
    if (!el) return;
    try {
      await navigator.clipboard.writeText(el.textContent.trim());
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
    } catch {
      btn.textContent = 'Select text';
    }
  });
});

// Pre-fill from query string
const params = new URLSearchParams(window.location.search);
if (params.get('host')) hostInput.value = params.get('host');
if (params.get('code')) codeInput.value = params.get('code').toUpperCase().slice(0, 6);

// Native PWA Install button
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.style.display = 'inline-flex';
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.style.display = 'none';
});

renderSavedHosts();
