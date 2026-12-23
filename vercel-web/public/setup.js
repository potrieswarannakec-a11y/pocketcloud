const SCENE_DURATION_MS = 6000;
const scenes = Array.from(document.querySelectorAll('.video-scene'));
const dots = Array.from(document.querySelectorAll('.video-dot'));
const progressFill = document.getElementById('progressFill');
const progressTrack = document.getElementById('progressTrack');
const playPauseBtn = document.getElementById('playPauseBtn');
const prevBtn = document.getElementById('prevBtn');
const nextBtn = document.getElementById('nextBtn');
const videoTime = document.getElementById('videoTime');

let currentIndex = 0;
let isPlaying = true;
let sceneElapsed = 0;
let lastTick = performance.now();
let rafId = null;

function formatSec(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const min = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${min}:${rem}`;
}

function renderScene(index) {
  currentIndex = (index + scenes.length) % scenes.length;
  sceneElapsed = 0;
  scenes.forEach((el, i) => {
    const active = i === currentIndex;
    el.classList.toggle('active', active);
    el.setAttribute('aria-hidden', active ? 'false' : 'true');
  });
  dots.forEach((dot, i) => {
    dot.classList.toggle('active', i === currentIndex);
    dot.setAttribute('aria-current', i === currentIndex ? 'true' : 'false');
  });
  updateProgressUi();
}

function updateProgressUi() {
  const totalMs = scenes.length * SCENE_DURATION_MS;
  const currentTotalMs = currentIndex * SCENE_DURATION_MS + sceneElapsed;
  const pct = Math.max(0, Math.min(100, (currentTotalMs / totalMs) * 100));
  progressFill.style.width = `${pct}%`;
  videoTime.textContent = `${formatSec(currentTotalMs)} / ${formatSec(totalMs)}`;
}

function tick(now) {
  const delta = now - lastTick;
  lastTick = now;

  if (isPlaying && !document.hidden) {
    sceneElapsed += delta;
    if (sceneElapsed >= SCENE_DURATION_MS) {
      renderScene(currentIndex + 1);
    } else {
      updateProgressUi();
    }
  }
  rafId = requestAnimationFrame(tick);
}

playPauseBtn.addEventListener('click', () => {
  isPlaying = !isPlaying;
  playPauseBtn.textContent = isPlaying ? 'Pause' : 'Play';
  lastTick = performance.now();
});

prevBtn.addEventListener('click', () => {
  renderScene(currentIndex - 1);
});

nextBtn.addEventListener('click', () => {
  renderScene(currentIndex + 1);
});

dots.forEach((dot, i) => {
  dot.addEventListener('click', () => renderScene(i));
});

progressTrack.addEventListener('click', (e) => {
  const rect = progressTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const totalMs = scenes.length * SCENE_DURATION_MS;
  const targetMs = ratio * totalMs;
  const nextIdx = Math.min(scenes.length - 1, Math.floor(targetMs / SCENE_DURATION_MS));
  renderScene(nextIdx);
  sceneElapsed = targetMs - nextIdx * SCENE_DURATION_MS;
  updateProgressUi();
});

// Copy buttons for advanced commands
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

renderScene(0);
lastTick = performance.now();
rafId = requestAnimationFrame(tick);
