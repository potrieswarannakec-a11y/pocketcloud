const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 8080;
const HOST = '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const RESEND_API_KEY = (process.env.RESEND_API_KEY || '').trim();
const FROM_EMAIL = (process.env.FROM_EMAIL || 'PocketCloud <onboarding@resend.dev>').trim();
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');

const INSTANCES_FILE = path.join(DATA_DIR, 'instances.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const SESSION_COOKIE = 'pc_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const IMAGE_PRESETS = {
  windows: {
    id: 'windows',
    label: 'Windows Desktop (Default)',
    image: null,
    minRamGb: 4,
    description: 'Default Windows workspace (uses Hyper-V / VirtualBox VM or isolated Windows user via RDP/RustDesk)'
  },
  ubuntu: {
    id: 'ubuntu',
    label: 'Ubuntu Desktop (Light option)',
    image: 'lscr.io/linuxserver/webtop:ubuntu-xfce',
    minRamGb: 1,
    description: 'Balanced Linux desktop for browsing, documents & coding'
  },
  alpine: {
    id: 'alpine',
    label: 'Alpine Mini (Ultra-light)',
    image: 'lscr.io/linuxserver/webtop:alpine-xfce',
    minRamGb: 0.5,
    description: 'Fast, ultra-light Linux desktop for lower-RAM hosts'
  },
  debian: {
    id: 'debian',
    label: 'Debian Desktop (Light option)',
    image: 'lscr.io/linuxserver/webtop:debian-xfce',
    minRamGb: 1,
    description: 'Clean, dependable Linux workstation'
  }
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJsonFile(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (err) {
    console.error(`Failed reading ${path.basename(file)}:`, err.message);
  }
  return fallback;
}

function writeJsonFile(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

const loadInstances = () => readJsonFile(INSTANCES_FILE, []);
const saveInstances = (list) => writeJsonFile(INSTANCES_FILE, list);
const loadUsers = () => readJsonFile(USERS_FILE, []);
const saveUsers = (list) => writeJsonFile(USERS_FILE, list);
const loadSessions = () => readJsonFile(SESSIONS_FILE, []);
const saveSessions = (list) => writeJsonFile(SESSIONS_FILE, list);

// Password hashing with scrypt + per-user random salt
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

// 6-digit Email OTP generation & delivery
function generateOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function escapeHtmlBasic(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendVerificationEmail(toEmail, userName, code) {
  if (RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: FROM_EMAIL,
          to: [toEmail],
          subject: `${code} is your PocketCloud verification code`,
          text: `Hi ${userName},\n\nYour PocketCloud verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not request this, you can ignore this email.`,
          html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 440px; margin: 0 auto; padding: 24px; color: #111827;">
            <h2 style="margin: 0 0 8px; font-size: 18px;">Verify your PocketCloud email</h2>
            <p style="margin: 0 0 18px; font-size: 14px; color: #4b5563;">Hi ${escapeHtmlBasic(userName)}, enter this code to finish setting up your account:</p>
            <div style="font-family: ui-monospace, monospace; font-size: 28px; font-weight: 700; letter-spacing: 0.2em; background: #f3f4f6; padding: 14px 18px; border-radius: 8px; text-align: center; margin-bottom: 18px;">${code}</div>
            <p style="margin: 0; font-size: 12px; color: #6b7280;">This code expires in 10 minutes. If you didn't request this, you can safely ignore this email.</p>
          </div>`
        })
      });
      if (res.ok) {
        return { ok: true, delivery: 'resend' };
      }
      const errText = await res.text();
      console.error('Resend API error:', res.status, errText);
      return { ok: false, error: 'Email service failed to send verification code.' };
    } catch (err) {
      console.error('Resend request failed:', err.message);
      return { ok: false, error: 'Could not reach email service.' };
    }
  }

  console.log('');
  console.log(`  [Email OTP - Local Mode] To: ${toEmail} | Code: ${code} (expires in 10 min)`);
  console.log('');
  return { ok: true, delivery: 'console' };
}

async function issueOtpForUser(user, users) {
  const code = generateOtp();
  const now = Date.now();
  user.otpHash = hashPassword(code);
  user.otpExpiresAt = now + OTP_TTL_MS;
  user.otpAttempts = 0;
  user.otpSentAt = now;
  saveUsers(users);
  return sendVerificationEmail(user.email, user.name, code);
}

// Simple rate limiter (per IP + bucket)
const rateBuckets = new Map();
function isRateLimited(ip, bucket, maxAttempts = 10, windowMs = 60000) {
  const key = `${ip}:${bucket}`;
  const now = Date.now();
  const entry = rateBuckets.get(key) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  rateBuckets.set(key, entry);
  return entry.count > maxAttempts;
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    cookies[k] = decodeURIComponent(v);
  }
  return cookies;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function createSession(userId, req, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const sessions = loadSessions().filter((s) => s.expiresAt > now);
  sessions.push({
    token,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS
  });
  saveSessions(sessions);

  const isHttps = req.headers['x-forwarded-proto'] === 'https';
  const flags = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps) flags.push('Secure');
  res.setHeader('Set-Cookie', flags.join('; '));
}

function clearSession(req, res) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (token) {
    const sessions = loadSessions().filter((s) => s.token !== token);
    saveSessions(sessions);
  }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function getAuthUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const now = Date.now();
  const sessions = loadSessions();
  const session = sessions.find((s) => s.token === token && s.expiresAt > now);
  if (!session) return null;
  const user = loadUsers().find((u) => u.id === session.userId);
  if (!user) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role };
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

function sendJson(res, statusCode, data) {
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

function redirect(res, location) {
  setSecurityHeaders(res);
  res.writeHead(302, { Location: location });
  res.end();
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 512000) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function runCommand(bin, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, stdout: stdout || '', stderr: stderr || error.message });
      } else {
        resolve({ ok: true, stdout: (stdout || '').trim(), stderr: (stderr || '').trim() });
      }
    });
  });
}

let dockerCache = { checkedAt: 0, installed: false, running: false, version: null };
async function checkDocker(force = false) {
  const now = Date.now();
  if (!force && now - dockerCache.checkedAt < 15000) {
    return dockerCache;
  }
  const ver = await runCommand('docker', ['--version'], 4000);
  if (!ver.ok) {
    dockerCache = { checkedAt: now, installed: false, running: false, version: null };
    return dockerCache;
  }
  const info = await runCommand('docker', ['info', '--format', '{{.ServerVersion}}'], 5000);
  dockerCache = {
    checkedAt: now,
    installed: true,
    running: info.ok,
    version: ver.stdout.replace(/^Docker version\s*/i, '').trim()
  };
  return dockerCache;
}

// Lightweight CPU sampling
let prevCpuSnapshot = snapshotCpu();
function snapshotCpu() {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function getCpuPercent() {
  const next = snapshotCpu();
  const idleDiff = next.idle - prevCpuSnapshot.idle;
  const totalDiff = next.total - prevCpuSnapshot.total;
  prevCpuSnapshot = next;
  if (totalDiff <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((1 - idleDiff / totalDiff) * 100)));
}

function getLanIp() {
  const nets = os.networkInterfaces();
  const preferred = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (net.address.startsWith('169.254.')) continue; // skip link-local
      if (net.address.startsWith('100.')) continue; // skip VPN adapters by default
      preferred.push(net.address);
    }
  }
  return preferred[0] || 'localhost';
}

function getBaseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  const host = req.headers.host;
  if (host && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
    return `${proto}://${host}`;
  }
  return `http://${getLanIp()}:${PORT}`;
}

function generatePairingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[bytes[i] % chars.length];
  return out;
}

function getNextPort(instances) {
  const used = new Set(instances.map((p) => p.port));
  let port = 3001;
  while (used.has(port)) port++;
  return port;
}

function sanitizeName(str, fallback = 'My Workspace') {
  return String(str || '').trim().replace(/[<>]/g, '').slice(0, 32) || fallback;
}

function sanitizeContainerName(id) {
  return 'pocketcloud-' + id.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function syncDockerStatuses(instances, docker) {
  if (!docker.running || instances.length === 0) return instances;
  const res = await runCommand('docker', ['ps', '-a', '--format', '{{.Names}}|{{.State}}'], 5000);
  if (!res.ok) return instances;
  const stateMap = new Map();
  for (const line of res.stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [name, state] = line.split('|');
    stateMap.set(name.trim(), (state || '').trim().toLowerCase());
  }
  let changed = false;
  for (const pc of instances) {
    if (pc.mode === 'docker' && pc.containerName && stateMap.has(pc.containerName)) {
      const nextStatus = stateMap.get(pc.containerName) === 'running' ? 'running' : 'stopped';
      if (pc.status !== nextStatus) {
        pc.status = nextStatus;
        changed = true;
      }
    }
  }
  if (changed) saveInstances(instances);
  return instances;
}

function enrichPc(pc, req) {
  const baseUrl = getBaseUrl(req);
  const hostOnly = req.headers.host ? req.headers.host.split(':')[0] : getLanIp();
  return {
    id: pc.id,
    name: pc.name,
    preset: pc.preset,
    presetLabel: pc.presetLabel,
    cpus: pc.cpus,
    memoryGb: pc.memoryGb,
    port: pc.port,
    pairingCode: pc.pairingCode,
    ownerId: pc.ownerId,
    isolated: true,
    mode: pc.mode,
    status: pc.status,
    createdAt: pc.createdAt,
    clientUrl: `${baseUrl}/client?code=${pc.pairingCode}`,
    desktopUrl: `http://${hostOnly}:${pc.port}`
  };
}

function serveStaticFile(relPath, res) {
  const filePath = path.normalize(path.join(PUBLIC_DIR, relPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    setSecurityHeaders(res);
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      setSecurityHeaders(res);
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    setSecurityHeaders(res);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';
  const ip = getClientIp(req);

  try {
    // --- AUTH: Status ---
    if (method === 'GET' && pathname === '/api/auth/me') {
      const users = loadUsers();
      const user = getAuthUser(req);
      return sendJson(res, 200, {
        hasUsers: users.length > 0,
        emailVerificationMode: RESEND_API_KEY ? 'resend' : 'console',
        user
      });
    }

    // --- AUTH: Register ---
    if (method === 'POST' && pathname === '/api/auth/register') {
      if (isRateLimited(ip, 'register', 8, 60000)) {
        return sendJson(res, 429, { error: 'Too many attempts. Please wait a minute.' });
      }
      const body = await readBody(req);
      const name = sanitizeName(body.name, '');
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      if (!name || name.length < 2) {
        return sendJson(res, 400, { error: 'Please enter your name (at least 2 characters).' });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { error: 'Please enter a valid email address.' });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: 'Password must be at least 8 characters long.' });
      }

      const users = loadUsers();
      if (users.some((u) => u.email === email)) {
        return sendJson(res, 409, { error: 'An account with that email already exists.' });
      }

      const isFirstUser = users.length === 0;
      const newUser = {
        id: crypto.randomBytes(6).toString('hex'),
        name,
        email,
        passwordHash: hashPassword(password),
        role: isFirstUser ? 'admin' : 'user',
        emailVerified: false,
        createdAt: new Date().toISOString()
      };
      users.push(newUser);

      const sent = await issueOtpForUser(newUser, users);
      if (!sent.ok) {
        // Keep user saved so they can retry resend, or return clean error
        return sendJson(res, 502, {
          requiresVerification: true,
          email: newUser.email,
          error: sent.error || 'Could not send verification email.'
        });
      }

      return sendJson(res, 201, {
        requiresVerification: true,
        email: newUser.email,
        delivery: sent.delivery,
        cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000)
      });
    }

    // --- AUTH: Verify Email OTP ---
    if (method === 'POST' && pathname === '/api/auth/verify-email') {
      if (isRateLimited(ip, 'verify-email', 12, 60000)) {
        return sendJson(res, 429, { error: 'Too many attempts. Please wait a minute.' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').replace(/\D/g, '');

      if (!email || code.length !== 6) {
        return sendJson(res, 400, { error: 'Enter the 6-digit verification code.' });
      }

      const users = loadUsers();
      const user = users.find((u) => u.email === email);
      if (!user) {
        return sendJson(res, 404, { error: 'Account not found.' });
      }
      if (user.emailVerified) {
        createSession(user.id, req, res);
        return sendJson(res, 200, {
          user: { id: user.id, name: user.name, email: user.email, role: user.role }
        });
      }
      if (!user.otpHash || !user.otpExpiresAt || Date.now() > user.otpExpiresAt) {
        return sendJson(res, 400, { error: 'Verification code expired. Please request a new code.' });
      }
      if ((user.otpAttempts || 0) >= OTP_MAX_ATTEMPTS) {
        return sendJson(res, 429, { error: 'Too many wrong attempts. Please request a new code.' });
      }

      if (!verifyPassword(code, user.otpHash)) {
        user.otpAttempts = (user.otpAttempts || 0) + 1;
        saveUsers(users);
        const remaining = Math.max(0, OTP_MAX_ATTEMPTS - user.otpAttempts);
        return sendJson(res, 401, {
          error: remaining > 0
            ? `Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} left.`
            : 'Too many wrong attempts. Please request a new code.'
        });
      }

      user.emailVerified = true;
      user.verifiedAt = new Date().toISOString();
      delete user.otpHash;
      delete user.otpExpiresAt;
      delete user.otpAttempts;
      delete user.otpSentAt;
      saveUsers(users);

      createSession(user.id, req, res);
      return sendJson(res, 200, {
        user: { id: user.id, name: user.name, email: user.email, role: user.role }
      });
    }

    // --- AUTH: Resend Email OTP ---
    if (method === 'POST' && pathname === '/api/auth/resend-otp') {
      if (isRateLimited(ip, 'resend-otp', 6, 60000)) {
        return sendJson(res, 429, { error: 'Too many resend requests. Please wait a minute.' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email) {
        return sendJson(res, 400, { error: 'Email address is required.' });
      }

      const users = loadUsers();
      const user = users.find((u) => u.email === email);
      if (!user || user.emailVerified) {
        return sendJson(res, 200, {
          ok: true,
          delivery: RESEND_API_KEY ? 'resend' : 'console',
          cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000)
        });
      }

      const elapsed = Date.now() - (user.otpSentAt || 0);
      if (elapsed < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
        return sendJson(res, 429, {
          error: `Please wait ${waitSec}s before requesting another code.`
        });
      }

      const sent = await issueOtpForUser(user, users);
      if (!sent.ok) {
        return sendJson(res, 502, { error: sent.error || 'Could not send verification email.' });
      }
      return sendJson(res, 200, {
        ok: true,
        delivery: sent.delivery,
        cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000)
      });
    }

    // --- AUTH: Login ---
    if (method === 'POST' && pathname === '/api/auth/login') {
      if (isRateLimited(ip, 'login', 10, 60000)) {
        return sendJson(res, 429, { error: 'Too many login attempts. Please wait a minute.' });
      }
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');

      const users = loadUsers();
      const user = users.find((u) => u.email === email);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return sendJson(res, 401, { error: 'Incorrect email or password.' });
      }

      if (user.emailVerified === false) {
        let delivery = RESEND_API_KEY ? 'resend' : 'console';
        const elapsed = Date.now() - (user.otpSentAt || 0);
        if (!user.otpHash || !user.otpExpiresAt || Date.now() > user.otpExpiresAt || elapsed >= OTP_RESEND_COOLDOWN_MS) {
          const sent = await issueOtpForUser(user, users);
          if (sent.ok) delivery = sent.delivery;
        }
        return sendJson(res, 403, {
          requiresVerification: true,
          email: user.email,
          delivery,
          cooldownSeconds: Math.max(0, Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - (user.otpSentAt || 0))) / 1000)),
          error: 'Please verify your email to continue.'
        });
      }

      createSession(user.id, req, res);
      return sendJson(res, 200, {
        user: { id: user.id, name: user.name, email: user.email, role: user.role }
      });
    }

    // --- AUTH: Logout ---
    if (method === 'POST' && pathname === '/api/auth/logout') {
      clearSession(req, res);
      return sendJson(res, 200, { ok: true });
    }

    // --- Protected API: Host Status ---
    if (method === 'GET' && pathname === '/api/status') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

      const docker = await checkDocker();
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const usedMem = totalMem - freeMem;
      const instances = loadInstances();
      const visible = user.role === 'admin'
        ? instances
        : instances.filter((p) => p.ownerId === user.id || (p.sharedWith || []).includes(user.id));

      return sendJson(res, 200, {
        hostname: os.hostname(),
        cpu: {
          cores: os.cpus().length,
          usagePercent: getCpuPercent()
        },
        memory: {
          totalGb: Number((totalMem / 1024 ** 3).toFixed(1)),
          usedGb: Number((usedMem / 1024 ** 3).toFixed(1)),
          usagePercent: Math.round((usedMem / totalMem) * 100)
        },
        baseUrl: getBaseUrl(req),
        lanIp: getLanIp(),
        serverPort: PORT,
        docker,
        presets: Object.values(IMAGE_PRESETS),
        totalPcs: visible.length,
        runningPcs: visible.filter((p) => p.status === 'running').length
      });
    }

    // --- Protected API: List PCs ---
    if (method === 'GET' && pathname === '/api/pcs') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

      const docker = await checkDocker();
      let instances = await syncDockerStatuses(loadInstances(), docker);
      if (user.role !== 'admin') {
        instances = instances.filter(
          (p) => p.ownerId === user.id || (p.sharedWith || []).includes(user.id)
        );
      }
      return sendJson(res, 200, {
        dockerRunning: docker.running,
        pcs: instances.map((p) => enrichPc(p, req))
      });
    }

    // --- Protected API: Create PC ---
    if (method === 'POST' && pathname === '/api/pcs') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

      const body = await readBody(req);
      const name = sanitizeName(body.name, 'Cloud Workspace');
      const maxCpus = os.cpus().length;
      const maxRam = Math.max(1, Math.floor(os.totalmem() / 1024 ** 3) - 1);
      const cpus = Math.max(1, Math.min(maxCpus, Number(body.cpus) || 2));
      const memoryGb = Math.max(1, Math.min(maxRam, Number(body.memoryGb) || 4));
      const preset = IMAGE_PRESETS[body.preset] || IMAGE_PRESETS.windows;

      const instances = loadInstances();
      const id = crypto.randomBytes(4).toString('hex');
      const port = getNextPort(instances);
      const pairingCode = generatePairingCode();
      const containerName = sanitizeContainerName(id);
      const volumeName = `${containerName}-data`;
      const docker = await checkDocker(true);

      let mode = preset.id === 'windows' ? 'windows' : 'preview';
      if (preset.id !== 'windows' && preset.image && docker.running) {
        const dockerArgs = [
          'run', '-d',
          '--name', containerName,
          '-p', `${port}:3000`,
          `--cpus=${cpus}`,
          `--memory=${Math.round(memoryGb * 1024)}m`,
          '--shm-size=1gb',
          '--pids-limit=256',
          '-v', `${volumeName}:/config`,
          '--restart', 'unless-stopped',
          preset.image
        ];
        const result = await runCommand('docker', dockerArgs, 120000);
        if (!result.ok) {
          return sendJson(res, 500, {
            error: 'Could not start desktop container.',
            details: result.stderr
          });
        }
        mode = 'docker';
      }

      const pc = {
        id,
        name,
        preset: preset.id,
        presetLabel: preset.label,
        image: preset.image,
        cpus,
        memoryGb,
        port,
        pairingCode,
        containerName,
        volumeName,
        ownerId: user.id,
        sharedWith: [],
        isolated: true,
        mode,
        status: 'running',
        createdAt: new Date().toISOString()
      };
      instances.push(pc);
      saveInstances(instances);
      return sendJson(res, 201, { pc: enrichPc(pc, req) });
    }

    // --- Protected API: Pair a Workspace by Code ---
    if (method === 'POST' && pathname === '/api/pair') {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });
      if (isRateLimited(ip, 'pair', 12, 60000)) {
        return sendJson(res, 429, { error: 'Too many pairing attempts. Please wait a minute.' });
      }
      const body = await readBody(req);
      const code = String(body.code || '').trim().toUpperCase();
      if (code.length !== 6) {
        return sendJson(res, 400, { error: 'Enter the 6-character workspace code.' });
      }
      const instances = loadInstances();
      const pc = instances.find((p) => p.pairingCode === code);
      if (!pc) {
        return sendJson(res, 404, { error: 'Workspace code not found.' });
      }
      if (pc.ownerId !== user.id && user.role !== 'admin') {
        pc.sharedWith = Array.isArray(pc.sharedWith) ? pc.sharedWith : [];
        if (!pc.sharedWith.includes(user.id)) {
          pc.sharedWith.push(user.id);
          saveInstances(instances);
        }
      }
      return sendJson(res, 200, { pc: enrichPc(pc, req) });
    }

    // --- Protected API: Start / Stop / Delete ---
    const pcMatch = pathname.match(/^\/api\/pcs\/([a-zA-Z0-9_-]+)(?:\/(start|stop))?$/);
    if (pcMatch) {
      const user = getAuthUser(req);
      if (!user) return sendJson(res, 401, { error: 'Please sign in first.' });

      const id = pcMatch[1];
      const action = pcMatch[2];
      const instances = loadInstances();
      const idx = instances.findIndex((p) => p.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Workspace not found.' });
      const pc = instances[idx];

      if (pc.ownerId !== user.id && user.role !== 'admin') {
        return sendJson(res, 403, { error: 'You do not have permission for this workspace.' });
      }

      const docker = await checkDocker();
      if (method === 'POST' && action === 'start') {
        if (pc.mode === 'docker' && docker.running) {
          const r = await runCommand('docker', ['start', pc.containerName], 20000);
          if (!r.ok) return sendJson(res, 500, { error: 'Failed to start workspace.' });
        }
        pc.status = 'running';
        saveInstances(instances);
        return sendJson(res, 200, { pc: enrichPc(pc, req) });
      }

      if (method === 'POST' && action === 'stop') {
        if (pc.mode === 'docker' && docker.running) {
          const r = await runCommand('docker', ['stop', pc.containerName], 20000);
          if (!r.ok) return sendJson(res, 500, { error: 'Failed to stop workspace.' });
        }
        pc.status = 'stopped';
        saveInstances(instances);
        return sendJson(res, 200, { pc: enrichPc(pc, req) });
      }

      if (method === 'DELETE' && !action) {
        if (pc.mode === 'docker' && docker.running) {
          await runCommand('docker', ['rm', '-f', pc.containerName], 20000);
          if (pc.volumeName) {
            await runCommand('docker', ['volume', 'rm', '-f', pc.volumeName], 15000);
          }
        }
        instances.splice(idx, 1);
        saveInstances(instances);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // --- Page Routes ---
    if (method === 'GET') {
      if (pathname === '/login') {
        return serveStaticFile('/login.html', res);
      }
      if (pathname === '/privacy') {
        return serveStaticFile('/privacy.html', res);
      }
      if (pathname === '/' || pathname === '/index.html') {
        const user = getAuthUser(req);
        if (!user) return redirect(res, '/login');
        if (user.role !== 'admin') return redirect(res, '/client');
        return serveStaticFile('/index.html', res);
      }
      if (pathname === '/client' || pathname === '/client/') {
        const user = getAuthUser(req);
        if (!user) {
          const next = encodeURIComponent(pathname + urlObj.search);
          return redirect(res, `/login?next=${next}`);
        }
        return serveStaticFile('/client.html', res);
      }
      return serveStaticFile(pathname, res);
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: 'Something went wrong on the server.' });
  }
});

server.listen(PORT, HOST, () => {
  const lanIp = getLanIp();
  console.log('');
  console.log('  PocketCloud server is running');
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://${lanIp}:${PORT}`);
  console.log(`  Email:   ${RESEND_API_KEY ? 'Resend API (live emails)' : 'Local console OTP (set RESEND_API_KEY for real emails)'}`);
  if (PUBLIC_URL) {
    console.log(`  Public:  ${PUBLIC_URL}`);
  }
  console.log('');
});
