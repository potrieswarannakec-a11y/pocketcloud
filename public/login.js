const tabLogin = document.getElementById('tabLogin');
const tabRegister = document.getElementById('tabRegister');
const authSubtitle = document.getElementById('authSubtitle');
const credentialsView = document.getElementById('credentialsView');
const verifyView = document.getElementById('verifyView');
const verifyNotice = document.getElementById('verifyNotice');
const verifyForm = document.getElementById('verifyForm');
const otpInput = document.getElementById('otpInput');
const verifyBtn = document.getElementById('verifyBtn');
const verifyError = document.getElementById('verifyError');
const backToLoginBtn = document.getElementById('backToLoginBtn');
const resendOtpBtn = document.getElementById('resendOtpBtn');

const nameField = document.getElementById('nameField');
const nameInput = document.getElementById('nameInput');
const emailInput = document.getElementById('emailInput');
const passwordInput = document.getElementById('passwordInput');
const submitBtn = document.getElementById('submitBtn');
const authForm = document.getElementById('authForm');
const authError = document.getElementById('authError');

let mode = 'login';
let pendingEmail = '';
let resendTimer = null;
const params = new URLSearchParams(window.location.search);
const nextPath = params.get('next');

function setMode(nextMode, isFirstRun = false) {
  mode = nextMode;
  authError.textContent = '';
  const isReg = mode === 'register';
  tabLogin.classList.toggle('active', !isReg);
  tabRegister.classList.toggle('active', isReg);
  nameField.style.display = isReg ? 'block' : 'none';
  nameInput.required = isReg;
  passwordInput.autocomplete = isReg ? 'new-password' : 'current-password';
  submitBtn.textContent = isReg ? 'Create account' : 'Sign in';

  if (isFirstRun && isReg) {
    authSubtitle.textContent = 'Create your Host Admin account to get started';
  } else {
    authSubtitle.textContent = isReg
      ? 'Create a private account for your workspace'
      : 'Sign in to open your private workspace';
  }
}

function startResendCooldown(seconds) {
  clearInterval(resendTimer);
  let remaining = Math.max(0, Number(seconds) || 0);
  if (remaining <= 0) {
    resendOtpBtn.disabled = false;
    resendOtpBtn.textContent = 'Resend code';
    return;
  }
  resendOtpBtn.disabled = true;
  resendOtpBtn.textContent = `Resend (${remaining}s)`;
  resendTimer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(resendTimer);
      resendOtpBtn.disabled = false;
      resendOtpBtn.textContent = 'Resend code';
    } else {
      resendOtpBtn.textContent = `Resend (${remaining}s)`;
    }
  }, 1000);
}

function showVerifyView(email, delivery, cooldownSeconds = 30) {
  pendingEmail = email;
  credentialsView.style.display = 'none';
  verifyView.style.display = 'block';
  verifyError.textContent = '';
  otpInput.value = '';
  authSubtitle.textContent = 'Verify your email address';

  if (delivery === 'resend') {
    verifyNotice.className = 'notice ok';
    verifyNotice.textContent = `We sent a 6-digit code to ${email}. Check your inbox or spam folder.`;
  } else {
    verifyNotice.className = 'notice warn';
    verifyNotice.textContent = `Local mode: No email API key is set yet. Check the PocketCloud server terminal for the 6-digit code sent to ${email}.`;
  }

  startResendCooldown(cooldownSeconds);
  otpInput.focus();
}

function showCredentialsView() {
  clearInterval(resendTimer);
  verifyView.style.display = 'none';
  credentialsView.style.display = 'block';
  setMode('login');
}

function redirectAfterAuth(user) {
  const dest = nextPath && nextPath.startsWith('/')
    ? nextPath
    : (user.role === 'admin' ? '/' : '/client');
  window.location.replace(dest);
}

tabLogin.addEventListener('click', () => setMode('login'));
tabRegister.addEventListener('click', () => setMode('register'));
backToLoginBtn.addEventListener('click', showCredentialsView);

otpInput.addEventListener('input', () => {
  otpInput.value = otpInput.value.replace(/\D/g, '').slice(0, 6);
});

async function initAuth() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    if (data.user) {
      redirectAfterAuth(data.user);
      return;
    }
    if (!data.hasUsers) {
      setMode('register', true);
    }
  } catch {
    authError.textContent = 'Could not reach the PocketCloud server.';
  }
}

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  submitBtn.disabled = true;
  submitBtn.textContent = mode === 'register' ? 'Creating account…' : 'Signing in…';

  try {
    const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
    const payload = {
      email: emailInput.value.trim(),
      password: passwordInput.value
    };
    if (mode === 'register') {
      payload.name = nameInput.value.trim();
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (data.requiresVerification) {
      showVerifyView(data.email || payload.email, data.delivery || 'console', data.cooldownSeconds ?? 30);
      return;
    }
    if (!res.ok) {
      authError.textContent = data.error || 'Authentication failed.';
      return;
    }
    redirectAfterAuth(data.user);
  } catch {
    authError.textContent = 'Network error. Please try again.';
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = mode === 'register' ? 'Create account' : 'Sign in';
  }
});

verifyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  verifyError.textContent = '';
  const code = otpInput.value.replace(/\D/g, '');
  if (code.length !== 6) {
    verifyError.textContent = 'Enter the 6-digit verification code.';
    return;
  }

  verifyBtn.disabled = true;
  verifyBtn.textContent = 'Verifying…';
  try {
    const res = await fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail, code })
    });
    const data = await res.json();
    if (!res.ok) {
      verifyError.textContent = data.error || 'Verification failed.';
      return;
    }
    redirectAfterAuth(data.user);
  } catch {
    verifyError.textContent = 'Network error. Please try again.';
  } finally {
    verifyBtn.disabled = false;
    verifyBtn.textContent = 'Verify email';
  }
});

resendOtpBtn.addEventListener('click', async () => {
  verifyError.textContent = '';
  resendOtpBtn.disabled = true;
  try {
    const res = await fetch('/api/auth/resend-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: pendingEmail })
    });
    const data = await res.json();
    if (!res.ok) {
      verifyError.textContent = data.error || 'Could not resend code.';
      resendOtpBtn.disabled = false;
      return;
    }
    verifyNotice.className = data.delivery === 'resend' ? 'notice ok' : 'notice warn';
    verifyNotice.textContent = data.delivery === 'resend'
      ? `A new 6-digit code was sent to ${pendingEmail}.`
      : `Local mode: A new 6-digit code for ${pendingEmail} was printed in the PocketCloud server terminal.`;
    startResendCooldown(data.cooldownSeconds || 30);
  } catch {
    verifyError.textContent = 'Network error. Please try again.';
    resendOtpBtn.disabled = false;
  }
});

initAuth();
