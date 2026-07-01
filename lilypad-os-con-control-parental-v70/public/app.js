const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const api = async (url, options = {}) => {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  const token = store.get('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo salio mal en el pantano.');
  return data;
};

const store = {
  get(key, fallback = null) {
    try { return JSON.parse(localStorage.getItem(`lily:${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) { localStorage.setItem(`lily:${key}`, JSON.stringify(value)); return value; }
};

const state = {
  me: store.get('me'),
  token: store.get('token'),
  users: [],
  posts: [],
  comments: [],
  chats: [],
  messages: [],
  notifications: [],
  notes: store.get('notes', []),
    files: store.get('files', []),
drawings: store.get('drawings', []),
  events: store.get('events', []),
  scores: store.get('scores', {}),
  settings: store.get('settings', { dark: false, volume: .7, brightness: 1, animations: true, iconSize: 92, lang: 'es', presentation: 'classic', callTone: 'frogloop', notifyTone: 'frog2' }),
  activeApp: null,
  call:null,
  audio: null,
  ambient: null,
  timerEnd: store.get('timerEnd'),
  alarmAt: store.get('alarmAt'),
  stopwatch: store.get('stopwatch', { running:false, startedAt:0, elapsed:0 }),
  socket: null,
  parentControl: null
};

const apps = [
  ['pond', '&#128056;', 'El Pantano'],
  ['voice', '&#127908;', 'Voice Mimic'],
  ['draw', '&#127912;', 'Dibujar'],
  ['camera', '&#128247;', 'Cámara'],
  ['music', '&#127925;', 'Música'],
  ['notes', '&#128221;', 'Notas'],
  ['games', '&#129513;', 'Juegos'],
  ['files', '&#128193;', 'Archivos'],
  ['calendar', '&#128197;', 'Calendario'],
  ['clock', '&#128338;', 'Reloj'],
  ['browser', '&#127760;', 'Navegador'],
  ['settings', '&#9881;', 'Ajustes']
];

const fakeUsers = [
  { id: 'bot_luna', name: 'Luna Lirio', username: 'luna', avatar: 'otter', status: 'online', followers: [], following: [] },
  { id: 'bot_max', name: 'Max Charquito', username: 'max', avatar: 'frog', status: 'away', followers: [], following: [] },
  { id: 'bot_nina', name: 'Nina Nube', username: 'nina', avatar: 'duck', status: 'online', followers: [], following: [] }
];

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toastLayer').append(el);
  setTimeout(() => el.remove(), 3600);
  sound(520, .05);
}


function notifyDevice(title, body = '') {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try { new Notification(title, { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' }); } catch {}
}

function reportParentActivity(type, text, level = 'warn', force = false) {
  const key = 'parentReport:' + type + ':' + text;
  const last = store.get(key, 0);
  if (!force && Date.now() - last < 60000) return;
  store.set(key, Date.now());
  fetch('/api/parent/activity', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, text, level, userId: state.me?.id || '' })
  }).catch(()=>{});
}

async function requestNotifyPermission() {
  if (!('Notification' in window)) return toast('Este dispositivo no acepta notificaciones del navegador.');
  const result = await Notification.requestPermission();
  toast(result === 'granted' ? 'Notificaciones activadas.' : 'Notificaciones no activadas.');
}function getAudioContext() {
  try {
    if (!state.audioCtx || state.audioCtx.state === 'closed') {
      state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (state.audioCtx.state === 'suspended') state.audioCtx.resume();
    return state.audioCtx;
  } catch { return null; }
}

function sound(freq = 440, len = .12, type = 'sine') {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    const volume = Number.isFinite(+state.settings.volume) ? +state.settings.volume : 0.75;
    gain.gain.exponentialRampToValueAtTime(Math.max(0.02, volume * 0.18), ctx.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + len + 0.03);
    return true;
  } catch { return false; }
}

function playNotifyTone(kind = state.settings.notifyTone || 'frog2') {
  const patterns = {
    frog2: [[220,.12,'sawtooth'],[160,.16,'sawtooth']],
    ding: [[880,.16,'triangle'],[1320,.10,'sine']],
    trumpets: [[523,.10,'square'],[659,.10,'square'],[784,.10,'square'],[1046,.16,'square']]
  };
  (patterns[kind] || patterns.frog2).forEach((n,i)=>setTimeout(()=>sound(n[0],n[1],n[2]), i*150));
}

function stopCallTone() {
  clearInterval(state.callToneTimer);
  state.callToneTimer = null;
}

function playCallTone(kind = state.settings.callTone || 'frogloop') {
  stopCallTone();
  const ring = () => {
    if (kind === 'crickets') { [3600,4200,3800,4400].forEach((f,i)=>setTimeout(()=>sound(f,.045,'sine'), i*95)); return; }
    if (kind === 'flybuzz') { [520,620,740,620,520].forEach((f,i)=>setTimeout(()=>sound(f,.055,'sawtooth'), i*80)); return; }
    [190,145,210].forEach((f,i)=>setTimeout(()=>sound(f,.12,'sawtooth'), i*120));
  };
  ring();
  state.callToneTimer = setInterval(ring, kind === 'crickets' ? 1200 : 1500);
}

function boot() {
  applySettings();
  renderDesktop();
  initSystemControls();
  setInterval(updateClock, 1000);
  setTimeout(() => {
    $('#boot').classList.add('hidden');
    $('#desktop').classList.remove('hidden');
    $('#os').classList.remove('booting');
    speak('Hola. Juguemos.');
  }, 1850);
  document.addEventListener('pointerdown', e => { getAudioContext(); ripple(e); lily.ensureWakeWordSoon(); }, { passive: true });
  $('#lilyClose')?.addEventListener('click', () => lily.close());
  initPwa();
  initSocket();
  bootstrap();
  lily.ensureWakeWordSoon();
}

async function bootstrap() {
  try {
    const data = await api('/api/bootstrap');
    Object.assign(state, data);
    state.settings = { dark: false, volume: .75, brightness: 1, animations: true, iconSize: 92, lang: 'es', background: 'pond', presentation: 'classic', callTone: 'frogloop', notifyTone: 'frog2', ...(store.get('settings', {}) || {}), ...(data.settings || {}) };
    store.set('settings', state.settings);
    state.users = mergeUsers(data.users);
    if (state.me) {
      const fresh = await api('/api/me').catch(() => null);
      if (fresh?.user) state.me = store.set('me', fresh.user);
    }
    renderOpenApp();
    $('#netState') && ($('#netState').textContent = navigator.onLine ? 'online' : 'offline');
  } catch {
    state.users = mergeUsers([]);
    $('#netState') && ($('#netState').textContent = 'offline');
  }
}

function mergeUsers(users) {
  return users;
}

function upsertById(list, item, first = false) {
  const idx = list.findIndex(existing => existing.id === item.id);
  if (idx >= 0) list.splice(idx, 1, item);
  else first ? list.unshift(item) : list.push(item);
}

function pondIsBusy() {
  const active = document.activeElement;
  return !!(
    $('#pondDrawer')?.classList.contains('open') ||
    active?.id === 'pondMsgText' ||
    active?.closest?.('.pond-live-compose') ||
    active?.closest?.('.pond-drawer')
  );
}

function renderLiveApp(force = false) {
  if (!state.activeApp) return;
  if (!force && state.activeApp === 'games' && +store.get('gamesPage', 0) === 0) return;
  if (!force && state.activeApp === 'pond' && pondIsBusy()) return;
  renderOpenApp();
}

function initSocket() {
  if (!window.io) return;
  state.socket = io();
  if (state.token) state.socket.emit('auth', state.token);
  state.socket.on('post:new', p => { upsertById(state.posts, p, true); renderLiveApp(); });
  state.socket.on('post:update', p => { upsertById(state.posts, p); renderLiveApp(); });
  state.socket.on('comment:new', c => { upsertById(state.comments, c); renderLiveApp(); });
  state.socket.on('chat:new', c => { upsertById(state.chats, c, true); renderLiveApp(); toast('Nuevo chat en el pantano.'); });
  state.socket.on('message:new', m => { upsertById(state.messages, m); renderLiveApp(); if (!state.me || m.userId !== state.me.id) { const sender = userName(m.userId); toast('Mensaje de ' + sender + '.'); notifyDevice('El Pantano', sender + ': ' + (m.text || 'te envio una foto')); playNotifyTone(); } });
  state.socket.on('message:delete', data => { state.messages = state.messages.filter(m => m.id !== data.id); renderLiveApp(); });
  state.socket.on('chat:delete', data => { state.chats = state.chats.filter(c => c.id !== data.id); if (store.get('activePondChat') === data.id) store.set('activePondChat', 'chat_general'); renderLiveApp(); });
  state.socket.on('notification', n => { state.notifications.unshift(n); toast(n.text); notifyDevice('Lilypad OS', n.text); playNotifyTone(); });
  state.socket.on('game:invite', invite => { state.notifications.unshift({ id: invite.id, text: invite.text, type:'game-invite', createdAt: Date.now() }); toast(invite.text); notifyDevice('Zona de Juego', invite.text); renderLiveApp(); });
  state.socket.on('game:start', room => { toast('La partida ya puede empezar.'); notifyDevice('Zona de Juego', 'Tu amigo aceptó la partida.'); store.set('activeGameRoom', room); renderOpenApp(); });
  state.socket.on('users:update', users => { state.users = mergeUsers(users); renderLiveApp(); });
  state.socket.on('presence:update', p => {
    const u = state.users.find(x => x.id === p.userId);
    if (u) u.status = p.status;
    renderLiveApp();
  });
  state.socket.on('parent:control', control => {
    const previousApp = state.activeApp;
    state.parentControl = control;
    renderDesktop();
    if (previousApp) {
      const permission = canUseApp(previousApp);
      if (!permission.ok) {
        const appName = appDisplayName(previousApp);
        reportParentActivity('blocked-app', (state.me?.name || 'Usuario') + ' tenía abierta ' + appName + '. ' + permission.reason, 'danger', true);
        toast(appName + ' fue bloqueada por Lily Control.');
        closeApp();
      }
    }
  });
  state.socket.on('parent:screenshot-request', data => { if (data?.parentId && data.parentId !== state.parentControl?.parentId) return; if (state.parentControl?.linked) sendParentScreenshot(); });
  state.socket.on('call:incoming', data => handleIncomingCall(data));
  state.socket.on('call:answer', data => handleCallAnswer(data));
  state.socket.on('call:ice', data => handleCallIce(data));
  state.socket.on('call:end', data => endPondCall('La llamada terminó.'));
  startRealtimeFallback();
}

function startRealtimeFallback() {
  if (state.realtimeFallback) return;
  state.realtimeFallback = setInterval(async () => {
    if (!state.token || document.hidden) return;
    try {
      const data = await api('/api/bootstrap');
      state.users = mergeUsers(data.users || []);
      state.chats = data.chats || state.chats;
      state.messages = data.messages || state.messages;
      state.notifications = data.notifications || state.notifications;
      state.parentControl = data.parentControl || state.parentControl;
      if (state.activeApp === 'pond') renderLiveApp();
      else if (state.activeApp === 'games' && +store.get('gamesPage', 0) === 1) renderOpenApp();
    } catch {}
  }, 3500);
}

function initPwa() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
  window.addEventListener('online', () => { if ($('#netState')) $('#netState').textContent = 'online'; });
  window.addEventListener('offline', () => { if ($('#netState')) $('#netState').textContent = 'offline'; });
}

function initSystemControls() {
  const shade = $('#systemShade');
  const handle = $('#shadeHandle');
  const openShade = () => { syncQuickControls(); shade?.classList.remove('hidden'); };
  const closeShade = () => shade?.classList.add('hidden');
  handle?.addEventListener('click', openShade);
  document.addEventListener('pointerdown', e => {
    if (e.clientY < 24) openShade();
    if (shade && !shade.classList.contains('hidden') && !e.target.closest('#systemShade') && !e.target.closest('#shadeHandle')) closeShade();
  }, { passive: true });
  $('#fullscreenBtn')?.addEventListener('click', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  $('#shadeLily')?.addEventListener('click', () => { closeShade(); lily.activate(true); });
  $('#quickVolume')?.addEventListener('input', e => { state.settings.volume = +e.target.value; saveSettings(); });
  $('#quickBright')?.addEventListener('input', e => { state.settings.brightness = +e.target.value; saveSettings(); });
  $('#liveNotch')?.addEventListener('click', e => {
    if (e.target.closest('[data-notch-accept]')) { acceptPondCall(); return; }
    if (e.target.closest('[data-notch-end]')) { endPondCall('Llamada finalizada.'); return; }
    if (state.call) { openApp('pond'); return; }
    if (state.timerEnd || state.alarmAt || state.stopwatch?.running) openApp('clock');
    else if (state.ambient) openApp('music');
    else showTimeOverlay();
  });
  $('#timeOverlay')?.addEventListener('click', () => { $('#timeOverlay').classList.add('hidden'); closeApp(); });
  syncQuickControls();
  updateClock();
}

function syncQuickControls() {
  const vol = $('#quickVolume');
  const bright = $('#quickBright');
  if (vol) vol.value = state.settings.volume ?? .75;
  if (bright) bright.value = state.settings.brightness ?? 1;
}

function saveSettings() {
  store.set('settings', state.settings);
  applySettings();
  syncQuickControls();
  if (state.me) api('/api/sync/settings', { method:'POST', body:JSON.stringify(state.settings) }).catch(()=>{});
}

function showTimeOverlay() {
  updateClock();
  closeApp();
  $('#timeOverlay')?.classList.remove('hidden');
  sound(540, .08, 'triangle');
}

function formatMs(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, '0');
  const m = String(Math.floor(total % 3600 / 60)).padStart(2, '0');
  const sec = String(total % 60).padStart(2, '0');
  return `${h}:${m}:${sec}`;
}

function stopwatchMs() {
  const sw = state.stopwatch || { running:false, startedAt:0, elapsed:0 };
  return (sw.elapsed || 0) + (sw.running ? Date.now() - sw.startedAt : 0);
}

function updateClockView() {
  const digital = $('#clockDigital');
  const date = $('#clockDate');
  const timer = $('#timerReadout');
  const sw = $('#stopwatchReadout');
  const alarm = $('#alarmReadout');
  const now = new Date();
  if (digital) digital.textContent = now.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit', second:'2-digit' });
  if (date) date.textContent = now.toLocaleDateString('es', { weekday:'long', day:'numeric', month:'long' });
  if (timer) timer.textContent = state.timerEnd ? formatMs(state.timerEnd - Date.now()) : '00:00:00';
  if (sw) sw.textContent = formatMs(stopwatchMs());
  if (alarm) alarm.textContent = state.alarmAt ? `Alarma: ${new Date(state.alarmAt).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}` : 'Sin alarma';
}

function checkClockAlerts() {
  if (state.timerEnd && Date.now() >= state.timerEnd) {
    state.timerEnd = null;
    store.set('timerEnd', null);
    notifySystem('Temporizador terminado', 'timer');
  }
  if (state.alarmAt && Date.now() >= state.alarmAt) {
    state.alarmAt = null;
    store.set('alarmAt', null);
    notifySystem('Alarma', 'alarm');
  }
}

function nextCalendarAlert() {
  const soon = Date.now() + 40 * 60000;
  return (state.events || []).map(ev => {
    if (!ev.date || !ev.time) return null;
    const at = new Date(`${ev.date}T${ev.time}`);
    return Number.isFinite(at.getTime()) ? { ...ev, at: at.getTime() } : null;
  }).filter(Boolean).sort((a,b) => a.at - b.at).find(ev => ev.at >= Date.now() && ev.at <= soon);
}

function notifySystem(text, kind = 'system') {
  toast(text);
  speak(text);
  for (let i = 0; i < 4; i++) setTimeout(() => sound(660 + i * 80, .12, 'triangle'), i * 190);
  updateNotch(text, kind);
}

function updateNotch(forcedText, kind) {
  const notch = $('#liveNotch');
  if (!notch) return;
  let text = forcedText || '';
  if (state.call?.status === 'incoming') {
    const name = escapeHtml(userName(state.call.from || state.call.peerId || ''));
    notch.innerHTML = '<span>llamada de ' + name + '</span><span class="notch-call-actions"><button data-notch-accept="1">Contestar</button><button data-notch-end="1">Colgar</button></span>';
    notch.classList.remove('hidden');
    notch.dataset.kind = 'call';
    return;
  }
  if (state.call?.status === 'connected') {
    const name = escapeHtml(userName(state.call.peerId || state.call.from || ''));
    notch.innerHTML = '<span>En llamada con ' + name + '</span><span class="notch-call-actions"><button data-notch-end="1">Colgar</button></span>';
    notch.classList.remove('hidden');
    notch.dataset.kind = 'call';
    return;
  }
  if (!text && state.timerEnd) text = `Timer ${formatMs(state.timerEnd - Date.now())}`;
  if (!text && state.stopwatch?.running) text = `Cronómetro ${formatMs(stopwatchMs())}`;
  if (!text && state.alarmAt) text = `Alarma ${new Date(state.alarmAt).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}`;
  const event = nextCalendarAlert();
  if (!text && event) text = `${event.title || 'Evento'} pronto`;
  if (!text && state.ambient) text = 'Música sonando';
  notch.textContent = text;
  notch.classList.toggle('hidden', !text);
  notch.dataset.kind = kind || (text ? 'live' : '');
}
function parentControl() {
  return state.parentControl || { linked: false, paused: false, blockedApps: [], chatEnabled: true, internet: 'wifi-data', bedtime: { enabled:false }, studyMode: { enabled:false, apps: [] } };
}

function isBedtimeNow(control = parentControl()) {
  const bed = control.bedtime || {};
  if (!bed.enabled) return false;
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const toMin = value => {
    const [h, m] = String(value || '00:00').split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const start = toMin(bed.start);
  const end = toMin(bed.end);
  return start <= end ? minutes >= start && minutes <= end : minutes >= start || minutes <= end;
}

function appDisplayName(id) {
  return apps.find(a => a[0] === id)?.[2] || id;
}

function canUseApp(id) {
  const control = parentControl();
  if (!control.linked) return { ok: true };
  if (control.paused) return { ok: false, reason: 'Lili Control ha pausado temporalmente esta Lilypad.' };
  if (isBedtimeNow(control)) return { ok: false, reason: 'Es hora de dormir.' };
  if (id === 'pond' && control.chatEnabled === false) return { ok: false, reason: 'El Pantano está desactivado por Lily Control.' };
  if ((control.blockedApps || []).includes(id)) return { ok: false, reason: appDisplayName(id) + ' está bloqueada por Lily Control.' };
  if (control.studyMode?.enabled && !(control.studyMode.apps || []).includes(id) && id !== 'settings') return { ok: false, reason: 'Modo estudio activo.' };
  if (id === 'browser' && control.internet === 'blocked') return { ok: false, reason: 'Internet está bloqueado.' };
  return { ok: true };
}

function visibleAppsForChild(list) {
  const control = parentControl();
  return list;
}

function renderParentLock(grid, message) {
  grid.dataset.presentation = 'lock';
  grid.innerHTML = `<section class="parent-lock"><div class="sleep-frog">🐸💤</div><h1>Lilypad pausada</h1><p>${message}</p></section>`;
}

function sendParentScreenshot() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 360, 640);
    g.addColorStop(0, '#42a5f5');
    g.addColorStop(1, '#4caf50');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 360, 640);
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    if (ctx.roundRect) ctx.roundRect(28, 46, 304, 116, 28); else ctx.rect(28, 46, 304, 116);
    ctx.fill();
    ctx.fillStyle = '#0b2b30';
    ctx.font = '700 28px system-ui';
    ctx.fillText('Lilypad actual', 52, 94);
    ctx.font = '600 18px system-ui';
    ctx.fillText(state.activeApp ? appDisplayName(state.activeApp) : 'Escritorio', 52, 126);
    ctx.font = '72px system-ui';
    ctx.fillText('🐸', 136, 300);
    state.socket?.emit('parent:screenshot', { image: canvas.toDataURL('image/png') });
  } catch {}
}

function renderDesktop() {
  const grid = $('#iconGrid');
  const mode = state.settings.presentation || 'classic';
  const control = parentControl();
  if (control.linked && (control.paused || isBedtimeNow(control))) return renderParentLock(grid, control.paused ? 'Lili Control ha pausado temporalmente esta Lilypad.' : 'Es hora de dormir.');
  grid.dataset.presentation = mode;
  const visibleApps = visibleAppsForChild(apps);
  const appList = mode === 'linear' ? visibleApps : visibleApps.filter(([id]) => id !== 'pond');
  const pondLocked = control.linked && !canUseApp('pond').ok;
  const pondButton = visibleApps.some(([id]) => id === 'pond') ? `
    <button class="pond-launch ${pondLocked ? 'is-blocked' : ''}" data-app="pond" aria-label="Abrir El Pantano">
      <span class="pond-launch-frog">&#128056;</span>
      <span class="pond-launch-title">El Pantano</span>
      <span class="pond-launch-sub">red social</span>
    </button>` : '';
  grid.innerHTML = mode === 'linear'
    ? appList.map(([id, emoji, name], i) => `
      <button class="app-icon linear-icon ${control.linked && !canUseApp(id).ok ? 'is-blocked' : ''}" data-app="${id}" data-linear-index="${i}" style="animation-delay:${i * .08}s">
        <span class="app-emoji">${emoji}</span><span class="app-label">${name}</span>
      </button>`).join('')
    : `${pondButton}
    ${appList.map(([id, emoji, name], i) => `
      <button class="app-icon orbit-${i % 12} ${control.linked && !canUseApp(id).ok ? 'is-blocked' : ''}" data-app="${id}" style="animation-delay:${i * .13}s">
        <span class="app-emoji">${emoji}</span><span class="app-label">${name}</span>
      </button>`).join('')}`;
  if (mode === 'linear') requestAnimationFrame(() => resetLinearCarousel(grid));
  bindLinearCarousel(grid);
  grid.onclick = e => {
    const btn = e.target.closest('[data-app]');
    if (btn) openApp(btn.dataset.app);
  };
}
function updateClock() {
  const now = new Date();
  const big = $('#bigTime');
  const bigDate = $('#bigDate');
  if (big) big.textContent = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (bigDate) bigDate.textContent = now.toLocaleDateString('es', { weekday:'long', day:'numeric', month:'long' });
  updateClockView();
  checkClockAlerts(now);
  updateNotch();
}

function cleanLinearClasses(btn) {
  btn.classList.remove('is-active', 'no-motion', 'from-right', 'from-left', 'exit-left', 'exit-right', 'at-center');
}
function resetLinearCarousel(grid) {
  if (!grid || grid.dataset.presentation !== 'linear') return;
  const current = Math.min(Number(grid.dataset.activeIndex || 0), apps.length - 1);
  grid.dataset.activeIndex = String(Math.max(0, current));
  grid.dataset.animating = '';
  grid.querySelectorAll('.linear-icon').forEach(btn => {
    const index = Number(btn.dataset.linearIndex || 0);
    cleanLinearClasses(btn);
    btn.style.transition = '';
    btn.style.transform = '';
    btn.style.opacity = '';
    btn.style.pointerEvents = '';
    if (index === Number(grid.dataset.activeIndex)) btn.classList.add('is-active', 'at-center');
    else btn.classList.add('from-right');
  });
}
function slideLinearCarousel(grid, direction) {
  if (!grid || grid.dataset.presentation !== 'linear' || grid.dataset.animating === 'yes') return;
  const items = [...grid.querySelectorAll('.linear-icon')];
  const total = items.length;
  if (!total) return;
  const current = Number(grid.dataset.activeIndex || 0);
  const next = (current + direction + total) % total;
  if (next === current) return;
  const currentBtn = items.find(btn => Number(btn.dataset.linearIndex) === current);
  const nextBtn = items.find(btn => Number(btn.dataset.linearIndex) === next);
  if (!currentBtn || !nextBtn) return;
  grid.dataset.animating = 'yes';
  items.forEach(btn => {
    cleanLinearClasses(btn);
    btn.classList.add('no-motion', direction > 0 ? 'from-right' : 'from-left');
  });
  currentBtn.classList.remove('from-right', 'from-left');
  currentBtn.classList.add('is-active', 'at-center', 'no-motion');
  nextBtn.classList.remove('from-right', 'from-left');
  nextBtn.classList.add('no-motion', direction > 0 ? 'from-right' : 'from-left');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    currentBtn.classList.remove('no-motion', 'at-center');
    currentBtn.classList.add(direction > 0 ? 'exit-left' : 'exit-right');
    nextBtn.classList.remove('no-motion', 'from-right', 'from-left');
    nextBtn.classList.add('is-active', 'at-center');
  }));
  setTimeout(() => {
    grid.dataset.activeIndex = String(next);
    items.forEach(btn => {
      const index = Number(btn.dataset.linearIndex || 0);
      cleanLinearClasses(btn);
      btn.classList.add('no-motion');
      if (index === next) btn.classList.add('is-active', 'at-center');
      else btn.classList.add(direction > 0 ? 'from-right' : 'from-left');
    });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      items.forEach(btn => btn.classList.remove('no-motion'));
      grid.dataset.animating = '';
    }));
  }, 470);
}
function bindLinearCarousel(grid) {
  if (!grid || grid.dataset.linearBound === 'yes') return;
  grid.dataset.linearBound = 'yes';
  let down = false;
  let startX = 0;
  let startY = 0;
  let startButton = null;
  grid.addEventListener('pointerdown', e => {
    if (grid.dataset.presentation !== 'linear') return;
    down = true;
    startButton = e.target.closest('[data-app]');
    startX = e.clientX;
    startY = e.clientY;
    grid.setPointerCapture?.(e.pointerId);
  });
  const finish = e => {
    if (!down) return;
    down = false;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const endButton = e.target.closest('[data-app]');
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      slideLinearCarousel(grid, dx < 0 ? 1 : -1);
    } else if (startButton && startButton.classList.contains('is-active')) {
      openApp(startButton.dataset.app);
    }
    startButton = null;
    grid.releasePointerCapture?.(e.pointerId);
  };
  grid.addEventListener('pointerup', finish);
  grid.addEventListener('pointercancel', e => { down = false; startButton = null; grid.releasePointerCapture?.(e.pointerId); });
  grid.addEventListener('wheel', e => {
    if (grid.dataset.presentation !== 'linear') return;
    e.preventDefault();
    if (grid.dataset.wheeling === 'yes') return;
    grid.dataset.wheeling = 'yes';
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    slideLinearCarousel(grid, delta > 0 ? 1 : -1);
    setTimeout(() => { grid.dataset.wheeling = ''; }, 520);
  }, { passive: false });
  grid.addEventListener('click', e => {
    if (grid.dataset.presentation === 'linear') {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  window.addEventListener('resize', () => resetLinearCarousel(grid));
}
function gamesHeaderTabs() {
  const page = +store.get('gamesPage', 0);
  return '<div class="header-tabs"><button class="' + (page === 0 ? 'active' : '') + '" data-games-tab-header="0">Juegos</button><button class="' + (page === 1 ? 'active' : '') + '" data-games-tab-header="1">Online</button></div>';
}

function openApp(id) {
  const permission = canUseApp(id);
  if (!permission.ok) {
    const name = state.me?.name || 'Usuario';
    toast(permission.reason);
    reportParentActivity('blocked-app', name + ' intentó abrir ' + appDisplayName(id) + '. ' + permission.reason, 'danger');
    return;
  }
  state.activeApp = id;
  const app = apps.find(a => a[0] === id);
  const layer = $('#windowLayer');
  layer.innerHTML = `
    <article class="app-window ${id === 'pond' ? 'pond-window' : ''}">
      <header class="window-head">
        <div class="window-title"><span class="title-icon">${app[1]}</span><span class="title-label">${app[2]}</span>${id === 'games' ? gamesHeaderTabs() : ''}</div>
        <div class="window-actions">
          <button title="Minimizar" data-min>&minus;</button>
          <button title="Cerrar" data-close>&times;</button>
        </div>
      </header>
      <section class="window-body" id="appBody"></section>
    </article>`;
  layer.onclick = e => {
    const headerTab = e.target.closest('[data-games-tab-header]');
    if (headerTab) { store.set('gamesPage', +headerTab.dataset.gamesTabHeader); renderOpenApp(); return; }
    if (e.target.matches('[data-close],[data-min]')) closeApp();
  };
  renderOpenApp();
  sound(600, .05);
}

function closeApp() {
  clearGameTimers();
  state.activeApp = null;
  $('#windowLayer').innerHTML = '';
}

function renderOpenApp() {
  const body = $('#appBody');
  if (!body || !state.activeApp) return;
  const renderers = { pond, voice, draw, camera, music, notes, games, files, calendar, clock, browser, settings };
  const freshBody = body.cloneNode(false);
  body.replaceWith(freshBody);
  const renderer = renderers[state.activeApp];
  try {
    freshBody.innerHTML = renderer ? renderer() : emptyApp(state.activeApp);
  } catch (err) {
    console.error(err);
    freshBody.innerHTML = emptyApp(state.activeApp, err.message);
  }
  bindApp(state.activeApp, freshBody);
  syncPondCallMedia();
}

function emptyApp(id, detail = '') {
  const app = apps.find(a => a[0] === id);
  return `<div class="panel stack empty-app"><h2>${escapeHtml(app?.[2] || 'App')}</h2><p>Esta app esta despertando. Vuelve a tocar su icono.</p>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</div>`;
}

function requireAccount() {
  if (state.me) return '';
  return `
    <div class="panel stack kid-card">
      <h2>El Pantano</h2>
      <p class="kid-help">Toca el boton grande para entrar y jugar.</p>
      <button class="big-action" id="quickKidBtn">Entrar rapido</button>
      <details>
        <summary>Entrar con mi cuenta</summary>
        <div class="stack" style="margin-top:10px">
          <input id="authName" placeholder="Nombre visible"><input id="authUser" placeholder="Usuario o correo">
          <input id="authEmail" placeholder="Correo para registro">
          <input id="authPass" type="password" placeholder="Contraseña">
          <div class="row">
            <button class="soft-btn primary" id="loginBtn">Entrar</button>
            <button class="soft-btn blue" id="registerBtn">Crear cuenta</button>
            <button class="soft-btn" id="recoverBtn">Ayuda</button>
          </div>
        </div>
      </details>
    </div>`;
}

function avatar(u) {
  const map = { frog: '&#128056;', duck: '&#128037;', otter: '&#129446;', lotus: '&#127800;', star: '&#11088;' };
  return u?.photo ? `<img class="avatar" src="${u.photo}" alt="">` : `<span class="avatar">${map[u?.avatar] || '&#128056;'}</span>`;
}

function userName(id) { return state.users.find(u => u.id === id)?.name || 'Amigo del pantano'; }

function pond() {
  const chats = state.me ? state.chats.filter(c => c.general || c.members.includes(state.me.id)) : [];
  const active = store.get('activePondChat', 'chat_general');
  const chat = chats.find(c => c.id === active) || chats.find(c => c.id === 'chat_general') || chats[0];
  const blocked = state.me?.blocked || [];
  const messages = chat ? state.messages.filter(m => m.chatId === chat.id && !m.deleted && !blocked.includes(m.userId)).sort((a, b) => a.createdAt - b.createdAt) : [];
  const privatePeer = chat && !chat.general && !chat.group && state.me ? chat.members.find(id => id !== state.me.id) : null;
  const contacts = state.users.filter(u => state.me && u.id !== state.me.id && !blocked.includes(u.id));
  const myFriends = state.me?.friends || [];
  const incomingRequests = state.me?.friendRequests || [];
  const friends = contacts.filter(u => myFriends.includes(u.id));
  const notFriends = contacts.filter(u => !myFriends.includes(u.id));
  const blockedUsers = state.users.filter(u => state.me && blocked.includes(u.id));
  const stories = state.posts.filter(p => p.storyUntil && p.storyUntil > Date.now()).sort((a, b) => b.createdAt - a.createdAt);
  const profile = state.me ? `<div class="pond-drawer-section pond-profile-box"><h3>Mi cuenta</h3><div class="pond-me-line">${avatar(state.me)}<span><b>${escapeHtml(state.me.name || state.me.username)}</b><small>@${escapeHtml(state.me.username || 'usuario')}</small></span></div><input id="profileName" placeholder="Mi nombre" value="${escapeHtml(state.me.name || '')}"><select id="profileAvatar"><option value="frog" ${state.me.avatar === 'frog' ? 'selected' : ''}>Sapo</option><option value="duck" ${state.me.avatar === 'duck' ? 'selected' : ''}>Pato</option><option value="lotus" ${state.me.avatar === 'lotus' ? 'selected' : ''}>Flor</option><option value="star" ${state.me.avatar === 'star' ? 'selected' : ''}>Estrella</option></select><button class="big-action" id="saveProfile">Guardar perfil</button><button class="soft-btn" id="enableNotify">Activar notificaciones</button></div>` : '';
  return `<div class="pond-online-shell">
    <aside class="pond-drawer" id="pondDrawer">
      <div class="pond-drawer-head"><b>El Pantano</b><button class="soft-btn" id="closePondDrawer">Cerrar</button></div>
      ${state.me ? `${profile}
      <div class="pond-drawer-section"><h3>Historias</h3><div class="story-rail">${stories.map(storyCard).join('') || '<p class="kid-help">Aún no hay historias.</p>'}</div><input id="storyText" placeholder="Mi historia"><label class="pond-upload-line">Foto para historia<input id="storyImage" type="file" accept="image/*"></label><button class="big-action" id="publishStory">Subir historia 24h</button></div>
      <div class="pond-drawer-section"><h3>Chats</h3>${chats.map(c => `<div class="pond-drawer-row"><button class="pond-drawer-item ${chat && c.id === chat.id ? 'active' : ''}" data-open-pond-chat="${c.id}"><span>${c.general ? 'Mundo' : c.group ? 'Grupo' : 'Privado'}</span><b>${escapeHtml(chatTitle(c))}</b><small>${c.general ? 'Todos en linea' : `${c.members.length} personas`}</small></button>${!c.general && (!c.ownerId || c.ownerId === state.me.id) ? `<button class="danger-mini" data-delete-chat="${c.id}">Eliminar</button>` : ''}</div>`).join('')}</div>
      <div class="pond-drawer-section"><h3>Crear grupo</h3><input id="pondGroupName" placeholder="Nombre del grupo"><select id="pondGroupMember">${contacts.map(u => `<option value="${u.id}">${escapeHtml(u.name)}</option>`).join('')}</select><button class="big-action" id="createPondGroup">Crear grupo</button></div>
      <div class="pond-drawer-section"><h3>Amigos</h3>${friends.map(u => `<div class="pond-friend-row"><button class="pond-friend" data-private-chat="${u.id}">${avatar(u)}<span><b>${escapeHtml(u.name)}</b><small>${u.status || 'offline'}</small></span><strong>Chat</strong></button><button class="danger-mini" data-block-user="${u.id}">Bloquear</button></div>`).join('') || '<p class="kid-help">Agrega amigos para jugar y chatear.</p>'}</div>
      <div class="pond-drawer-section"><h3>Solicitudes</h3>${incomingRequests.map(id => state.users.find(u => u.id === id)).filter(Boolean).map(u => `<div class="pond-friend-row"><div class="pond-friend">${avatar(u)}<span><b>${escapeHtml(u.name)}</b><small>Quiere ser tu amigo</small></span></div><button class="soft-btn primary" data-accept-friend="${u.id}">Aceptar</button></div>`).join('') || '<p class="kid-help">No hay solicitudes.</p>'}</div>
      <div class="pond-drawer-section"><h3>Buscar amigos</h3>${notFriends.map(u => `<div class="pond-friend-row"><button class="pond-friend" data-private-chat="${u.id}">${avatar(u)}<span><b>${escapeHtml(u.name)}</b><small>@${escapeHtml(u.username || '')}</small></span></button><button class="soft-btn" data-add-friend="${u.id}">Agregar</button></div>`).join('') || '<p class="kid-help">No hay personas nuevas.</p>'}</div>
      <div class="pond-drawer-section"><h3>Contactos privados</h3>${contacts.map(u => `<div class="pond-friend-row"><button class="pond-friend" data-private-chat="${u.id}">${avatar(u)}<span><b>${escapeHtml(u.name)}</b><small>${u.status || 'offline'}</small></span><strong>Privado</strong></button><button class="danger-mini" data-block-user="${u.id}">Bloquear</button></div>`).join('') || '<p class="kid-help">Cuando otros creen cuenta, aparecerán aquí.</p>'}</div><div class="pond-drawer-section"><h3>Bloqueados</h3>${blockedUsers.map(u => `<div class="pond-friend-row"><div class="pond-friend">${avatar(u)}<span><b>${escapeHtml(u.name)}</b><small>No puede escribirte</small></span></div><button class="soft-btn" data-unblock-user="${u.id}">Desbloquear</button></div>`).join('') || '<p class="kid-help">No hay personas bloqueadas.</p>'}</div>` : requireAccount()}
    </aside>
    <section class="pond-live-chat">
      <header class="pond-live-head"><button class="hamburger" id="openPondDrawer" aria-label="Menu"><span></span><span></span><span></span></button><div class="grow"><b>${escapeHtml(chat ? chatTitle(chat) : 'El Pantano')}</b><small>${state.me ? 'Chat online en tiempo real' : 'Crea tu cuenta para escribir'}</small></div>${privatePeer ? `<button class="pond-call-btn" data-call-user="${privatePeer}">Llamar</button>` : ''}<button class="pond-exit" id="pondExit">Salir</button><span class="online-dot"></span></header>
      ${pondCallBanner()}<div class="pond-live-messages" id="pondMessages">${messages.map(pondMessageCard).join('') || '<div class="empty-chat">Todavía no hay mensajes. Toca las 3 rayitas para elegir contacto.</div>'}</div>
      ${state.me && chat ? `<div class="pond-live-compose"><label class="pond-file">Foto<input id="pondMsgImage" type="file" accept="image/*"></label><input id="pondMsgText" placeholder="Escribe aquí"><button id="sendPondMsg">Enviar</button></div>` : `<div class="pond-live-compose locked">${state.me ? 'Abre o crea un chat.' : 'Abre el menu y crea tu cuenta.'}</div>`}
    </section>
  </div>`;
}

function pondCallBanner() {
  const call = state.call;
  if (!call) return '<div class="pond-call-screen hidden"></div>';
  const peer = state.users.find(u => u.id === (call.peerId || call.from));
  const name = escapeHtml(peer?.name || userName(call.peerId || call.from || ''));
  const incoming = call.status === 'incoming';
  const video = call.video ? '<div class="pond-video-grid"><video id="remoteCallVideo" autoplay playsinline></video><video id="localCallVideo" autoplay muted playsinline></video></div>' : '<div class="pond-call-person">' + avatar(peer || {}) + '<h2>' + name + '</h2><p>' + (incoming ? 'te está llamando' : call.status === 'connected' ? 'en llamada' : 'llamando...') + '</p></div>';
  return '<div class="pond-call-screen ' + (call.video ? 'video' : '') + '">' + video + '<div class="pond-call-controls"><button class="soft-btn blue" id="togglePondVideo">' + (call.video ? 'Quitar video' : 'Cambiar a videollamada') + '</button><button class="soft-btn" id="togglePondMic">' + (call.muted ? 'Activar microfono' : 'Desactivar microfono') + '</button>' + (incoming ? '<button class="soft-btn primary" id="acceptPondCall">Contestar</button>' : '') + '<button class="soft-btn warn" id="endPondCall">Colgar</button></div></div>';
}

function syncPondCallMedia() {
  const call = state.call;
  if (!call) return;
  const remoteAudio = $('#pondRemoteAudio');
  if (remoteAudio && call.remoteStream) remoteAudio.srcObject = call.remoteStream;
  const remoteVideo = $('#remoteCallVideo');
  if (remoteVideo && call.remoteStream) remoteVideo.srcObject = call.remoteStream;
  const localVideo = $('#localCallVideo');
  if (localVideo && call.stream) localVideo.srcObject = call.stream;
}

function setRemoteCallStream(stream) {
  const call = state.call;
  if (!call || !stream) return;
  call.remoteStream = stream;
  ensureRemoteAudio().srcObject = stream;
  if (stream.getVideoTracks().some(track => track.readyState !== 'ended')) {
    call.video = true;
    renderLiveApp(true);
  }
  syncPondCallMedia();
  setTimeout(syncPondCallMedia, 0);
}

async function enableLocalCallVideo(call) {
  if (!call?.pc || !call?.stream) return false;
  if (call.videoTrack && call.videoTrack.readyState !== 'ended') return true;
  const videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  const track = videoStream.getVideoTracks()[0];
  if (!track) return false;
  call.videoTrack = track;
  call.stream.addTrack(track);
  call.pc.addTrack(track, call.stream);
  call.video = true;
  track.addEventListener('ended', () => {
    if (state.call === call) {
      call.video = false;
      call.videoTrack = null;
      renderLiveApp(true);
    }
  });
  return true;
}

function ensureRemoteAudio() {
  let audio = $('#pondRemoteAudio');
  if (!audio) {
    audio = document.createElement('audio');
    audio.id = 'pondRemoteAudio';
    audio.autoplay = true;
    audio.playsInline = true;
    document.body.appendChild(audio);
  }
  return audio;
}

async function createPondPeer(peerId) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  stream.getTracks().forEach(track => pc.addTrack(track, stream));
  pc.ontrack = event => {
    const stream = event.streams?.[0];
    if (stream) setRemoteCallStream(stream);
  };
  pc.onicecandidate = event => {
    if (event.candidate) state.socket?.emit('call:ice', { to: peerId, candidate: event.candidate });
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected' && state.call) { state.call.status = 'connected'; renderLiveApp(true); setTimeout(syncPondCallMedia, 0); }
    if (['failed','disconnected','closed'].includes(pc.connectionState)) endPondCall('Llamada finalizada.');
  };
  return { pc, stream };
}

async function startPondCall(peerId) {
  if (!state.me || !state.socket) return toast('Inicia sesión para llamar.');
  if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('Este navegador no permite llamadas aquí.');
  try {
    if (state.call) endPondCall('Nueva llamada.');
    const { pc, stream } = await createPondPeer(peerId);
    state.call = { peerId, pc, stream, status: 'calling', muted:false, video:false };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    state.socket.emit('call:offer', { to: peerId, chatId: store.get('activePondChat'), offer });
    updateNotch();
    renderLiveApp(true);
  } catch (err) {
    toast('No se pudo iniciar la llamada: ' + err.message);
    endPondCall();
  }
}

async function handleIncomingCall(data) {
  if (!data?.from) return;
  if (data.renegotiate && state.call?.pc && data.from === state.call.peerId) {
    await state.call.pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    try { await enableLocalCallVideo(state.call); } catch (err) { toast('Tu camara no pudo sumarse: ' + err.message); }
    const answer = await state.call.pc.createAnswer();
    await state.call.pc.setLocalDescription(answer);
    state.socket?.emit('call:answer', { to: data.from, answer, renegotiate:true });
    state.call.video = true;
    renderLiveApp(true);
    setTimeout(syncPondCallMedia, 0);
    return;
  }
  if (state.call) state.socket?.emit('call:end', { to: data.from });
  state.call = { peerId: data.from, from: data.from, offer: data.offer, chatId: data.chatId, status: 'incoming', muted:false, video:false };
  playCallTone();
  updateNotch();
  toast(userName(data.from) + ' te está llamando.');
  notifyDevice('El Pantano', userName(data.from) + ' te está llamando.');
  renderLiveApp(true);
}

async function acceptPondCall() {
  const call = state.call;
  if (!call?.offer || !call.peerId) return;
  try {
    const { pc, stream } = await createPondPeer(call.peerId);
    stopCallTone();
    state.call = { ...call, pc, stream, status: 'connected', muted:false, video:false };
    await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    state.socket?.emit('call:answer', { to: call.peerId, answer });
    renderLiveApp(true);
  } catch (err) {
    toast('No se pudo aceptar: ' + err.message);
    endPondCall();
  }
}

async function handleCallAnswer(data) {
  if (!state.call?.pc || data.from !== state.call.peerId) return;
  await state.call.pc.setRemoteDescription(new RTCSessionDescription(data.answer));
  stopCallTone();
  state.call.status = 'connected';
  if (data.renegotiate) state.call.video = true;
  updateNotch();
  renderLiveApp(true);
  setTimeout(syncPondCallMedia, 0);
}

async function handleCallIce(data) {
  if (!state.call?.pc || data.from !== state.call.peerId || !data.candidate) return;
  try { await state.call.pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch {}
}

function togglePondMic() {
  const call = state.call;
  if (!call?.stream) return;
  call.muted = !call.muted;
  call.stream.getAudioTracks().forEach(track => track.enabled = !call.muted);
  renderLiveApp(true);
}

async function togglePondVideo() {
  const call = state.call;
  if (!call?.pc || !call?.stream) return;
  try {
    if (!call.video) {
      await enableLocalCallVideo(call);
      const offer = await call.pc.createOffer();
      await call.pc.setLocalDescription(offer);
      state.socket?.emit('call:offer', { to: call.peerId, chatId: store.get('activePondChat'), offer, renegotiate:true });
      call.video = true;
      renderLiveApp(true);
      setTimeout(syncPondCallMedia, 0);
    } else {
      call.videoTrack?.stop();
      call.videoTrack = null;
      call.video = false;
    }
    renderLiveApp(true);
    setTimeout(syncPondCallMedia, 0);
  } catch (err) { toast('No se pudo activar video: ' + err.message); }
}

function endPondCall(message = '') {
  const call = state.call;
  if (call?.peerId && state.socket) state.socket.emit('call:end', { to: call.peerId });
  call?.stream?.getTracks?.().forEach(track => track.stop());
  call?.pc?.close?.();
  stopCallTone();
  const audio = $('#pondRemoteAudio');
  if (audio) audio.srcObject = null;
  const rv = $('#remoteCallVideo'); if (rv) rv.srcObject = null;
  const lv = $('#localCallVideo'); if (lv) lv.srcObject = null;
  state.call = null;
  updateNotch();
  if (message) toast(message);
  renderLiveApp(true);
}

function chatTitle(chat) {
  if (!chat) return 'El Pantano';
  if (!state.me || chat.group || chat.general) return chat.name || 'Chat';
  const otherId = chat.members.find(id => id !== state.me.id);
  return userName(otherId) || chat.name || 'Privado';
}

function storyCard(p) {
  const author = state.users.find(u => u.id === p.userId);
  const mins = Math.max(1, Math.round((p.storyUntil - Date.now()) / 60000));
  return `<article class="story-card">${avatar(author)}<b>${escapeHtml(userName(p.userId))}</b>${p.image ? `<img src="${p.image}" alt="">` : ''}<p>${escapeHtml(p.text || '')}</p><small>${mins} min</small></article>`;
}
function pondMessageCard(m) {
  const mine = state.me && m.userId === state.me.id;
  return `<article class="live-msg ${mine ? 'mine' : ''}">
    ${mine ? '' : avatar(state.users.find(u => u.id === m.userId))}
    <div class="live-bubble"><b>${mine ? 'Yo' : escapeHtml(userName(m.userId))}</b>${m.text ? `<p>${escapeHtml(m.text)}</p>` : ''}${m.image ? `<img src="${m.image}" alt="">` : ''}${m.gameInvite ? gameInviteControls(m, mine) : ''}<small>${new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>${mine ? `<button class="msg-delete" data-delete-message="${m.id}">Eliminar</button>` : ''}</div>
  </article>`;
}

function postCard(p) {
  const comments = state.comments.filter(c => c.postId === p.id);
  const liked = state.me && p.likes?.includes(state.me.id);
  const mine = state.me && p.userId === state.me.id;
  const author = state.users.find(u => u.id === p.userId);
  return `<article class="pond-message ${mine ? 'mine' : ''}" data-post="${p.id}">
    <div class="pond-message-avatar">${avatar(author)}</div>
    <div class="pond-bubble">
      <div class="pond-bubble-name">${mine ? 'Yo' : userName(p.userId)} ${p.storyUntil ? '<span> historia</span>' : ''}</div>
      ${p.text ? `<p>${escapeHtml(p.text)}</p>` : ''}${p.image ? `<img src="${p.image}" alt="">` : ''}${p.drawing ? `<img src="${p.drawing}" alt="">` : ''}
      <div class="pond-meta"><span>${new Date(p.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><button class="bubble-action" data-like="${p.id}">Me gusta ${p.likes?.length || 0}</button></div>
      ${comments.length ? `<div class="pond-replies">${comments.map(c => `<div><b>${userName(c.userId)}</b> ${escapeHtml(c.text)}</div>`).join('')}</div>` : ''}
      ${state.me ? `<div class="pond-reply-row"><input data-comment-input="${p.id}" placeholder="Responder"><button data-comment="${p.id}">Enviar</button></div>` : ''}
    </div>
  </article>`;
}

function botPosts() {
  const now = Date.now();
  return [
    { id: 'botp1', userId: 'bot_luna', text: 'Hoy encontre una hoja gigante para leer cuentos.', likes: ['bot_max'], createdAt: now - 4500000 },
    { id: 'botp2', userId: 'bot_max', text: 'Reto del dia: dibuja una rana con sombrero amarillo.', likes: [], createdAt: now - 9000000 },
    { id: 'botp3', userId: 'bot_nina', text: 'La lluvia suena como música suave.', likes: ['bot_luna'], createdAt: now - 12000000 }
  ];
}

function chat() {
  const chats = state.me ? state.chats.filter(c => c.members.includes(state.me.id)) : [];
  const active = store.get('activeChat') || chats[0]?.id;
  const messages = state.messages.filter(m => m.chatId === active);
  return `<div class="grid-2">
    <aside class="stack">${requireAccount()}${state.me ? `<div class="panel stack"><input id="chatName" placeholder="Nombre del grupo"><select id="chatMember">${state.users.filter(u => u.id !== state.me.id).map(u => `<option value="${u.id}">${u.name}</option>`).join('')}</select><button class="soft-btn primary" id="newChat">Crear chat</button></div>` : ''}
    ${chats.map(c => `<button class="chat-item row" data-open-chat="${c.id}"><span class="avatar">${c.group ? '&#128101;' : '&#128172;'}</span><span>${c.name}</span></button>`).join('')}</aside>
    <section class="panel stack">${active ? `<h3>${chats.find(c => c.id === active)?.name || 'Chat'}</h3><div class="stack">${messages.map(m => `<div class="post"><b>${userName(m.userId)}</b><p>${escapeHtml(m.text)}</p>${m.image ? `<img src="${m.image}">` : ''}<div class="mini">${m.readBy?.length > 1 ? 'Leido' : 'Enviado'}</div></div>`).join('')}</div><div id="typingLine" class="mini"></div><div class="row"><input id="msgText" class="grow" placeholder="Mensaje, emoji o sticker"><button class="soft-btn">&#128522;</button><button class="soft-btn blue" id="sendMsg">Enviar</button></div>` : '<h3>Crea o abre un chat.</h3>'}</section>
  </div>`;
}

function voice() {
  return `<div class="stack">
    <textarea id="voiceText">Hola, soy Lily. Puedo hablar suave, rapido, lento o con voz juguetona.</textarea>
    <div class="row"><select id="voiceSelect" class="grow"></select><label>Velocidad <input id="voiceRate" type="range" min=".5" max="1.8" step=".1" value="1"></label><label>Tono <input id="voicePitch" type="range" min=".5" max="2" step=".1" value="1.1"></label><label>Volumen <input id="voiceVol" type="range" min="0" max="1" step=".1" value=".8"></label></div>
    <div id="voiceStatus" class="kid-help">Toca Hablar para probar.</div><div class="row"><button class="soft-btn primary" id="speakBtn">Hablar</button><button class="soft-btn" id="recBtn">Grabar</button><button class="soft-btn" id="playRecBtn">Reproducir grabacion</button><select id="voiceFx"><option>normal</option><option>robot</option><option>eco</option><option>grave</option><option>agudo</option></select><a class="soft-btn" id="downloadRec">Descargar</a></div>
  </div>`;
}

function draw() {
  return `<div class="stack canvas-wrap">
    <div class="row"><button class="soft-btn tool active" data-tool="pen">Lapiz</button><button class="soft-btn tool" data-tool="brush">Pincel</button><button class="soft-btn tool" data-tool="marker">Marcador</button><button class="soft-btn tool" data-tool="eraser">Borrador</button><button class="soft-btn" id="fillCanvas">Cubeta</button><input id="drawColor" type="color" value="#4CAF50" style="width:64px"><input id="drawSize" type="range" min="2" max="40" value="8"><button class="soft-btn" id="undoDraw">Undo</button><button class="soft-btn" id="redoDraw">Redo</button><button class="soft-btn" id="shapeDraw">Figura</button><button class="soft-btn" id="textDraw">Texto</button><button class="soft-btn primary" id="saveDraw">Guardar</button><button class="soft-btn blue" id="shareDraw">Compartir</button></div>
    <canvas id="drawCanvas" width="1100" height="620"></canvas>
    <div class="row">${state.drawings.map(d => `<button class="soft-btn" data-open-drawing="${d.id}">${d.name}</button>`).join('')}</div>
  </div>`;
}

function camera() {
  return `<div class="stack">
    <div class="camera-view"><video id="camVideo" autoplay playsinline></video><canvas id="camCanvas" class="hidden"></canvas></div>
    <div class="row"><button class="soft-btn primary" id="startCam">Abrir cámara</button><button class="soft-btn" id="switchCam">Cambiar</button><button class="soft-btn blue" id="snapCam">Foto</button><select id="camFilter"><option value="none">Normal</option><option value="sepia(1)">Sepia</option><option value="saturate(1.7)">Colorido</option><option value="grayscale(1)">B/N</option></select><input id="uploadImage" type="file" accept="image/*"><button class="soft-btn" id="saveCam">Guardar</button></div>
  </div>`;
}

function music() {
  return `<div class="music-app stack">
    <section class="panel music-hero">
      <div><h3>Sonidos bonitos</h3><p id="musicNow">Elige un sonido suave del pantano.</p></div>
      <button class="soft-btn danger" id="stopTone">Parar</button>
    </section>
    <section class="sound-grid">
      <button class="sound-card rain" data-tone="rain"><span>&#9748;</span><b>Lluvia suave</b><small>Agua tranquila</small></button>
      <button class="sound-card frog" data-tone="frog"><span>&#128056;</span><b>Ranas felices</b><small>Croac croac bajito</small></button>
      <button class="sound-card nature" data-tone="nature"><span>&#127807;</span><b>Naturaleza</b><small>Brisa y pajaritos</small></button>
      <button class="sound-card night" data-tone="night"><span>&#10024;</span><b>Noche del estanque</b><small>Calma para descansar</small></button>
    </section>
    <section class="panel stack music-files">
      <h3>Mis canciones</h3>
      <input id="musicFile" type="file" accept="audio/*" multiple>
      <audio id="player" controls style="width:100%"></audio>
      <div class="row"><button class="soft-btn" id="shuffleMusic">Aleatorio</button><button class="soft-btn" id="repeatMusic">Repetir</button><label class="volume-pill">Volumen <input id="musicVol" type="range" min="0" max="1" step=".05" value="${state.settings.volume}"></label></div>
      <div id="playlist" class="stack"></div>
    </section>
  </div>`;
}

function bindVoice(root) {
  const select = $('#voiceSelect', root);
  const text = $('#voiceText', root);
  let recorder = null;
  let chunks = [];
  let recordingUrl = '';

  const loadVoices = () => {
    const voices = speechSynthesis?.getVoices?.() || [];
    select.innerHTML = voices.map((v, i) => `<option value="${i}">${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`).join('') || '<option value="-1">Voz del dispositivo</option>';
    const es = voices.findIndex(v => v.lang?.startsWith('es'));
    if (es >= 0) select.value = String(es);
  };
  loadVoices();
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
  setTimeout(loadVoices, 350);

  const speakMimic = () => {
    const fx = $('#voiceFx', root).value;
    const rate = +$('#voiceRate', root).value || 1;
    const pitch = +$('#voicePitch', root).value || 1;
    const volume = +$('#voiceVol', root).value || .8;
    const opts = {
      voiceIndex: +select.value,
      rate: fx === 'robot' ? Math.max(.75, rate * .9) : rate,
      pitch: fx === 'grave' ? .55 : fx === 'agudo' ? 1.85 : fx === 'robot' ? .72 : pitch,
      volume,
      timeout: Math.max(2500, (text.value || '').length * 90)
    };
    speak(text.value || 'Hola, soy Lily.', opts);
    if (fx === 'eco') setTimeout(() => speak(text.value || 'eco', { ...opts, volume: volume * .35, rate: rate * .96, timeout: 1800 }), 330);
    if (fx === 'robot') {
      const words = (text.value || 'robot').split(/\s+/).slice(0, 6);
      words.forEach((_, i) => setTimeout(() => sound(180 + i * 35, .05, 'square'), i * 90));
    }
  };

  $('#speakBtn', root)?.addEventListener('click', () => { $('#voiceStatus', root).textContent = 'Hablando...'; speakMimic(); });
  $('#recBtn', root)?.addEventListener('click', async e => {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      e.target.textContent = 'Grabar';
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast('Este navegador no permite grabar aquí.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio:true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = ev => { if (ev.data.size) chunks.push(ev.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (recordingUrl) URL.revokeObjectURL(recordingUrl);
        recordingUrl = URL.createObjectURL(blob);
        $('#downloadRec', root).href = recordingUrl;
        $('#downloadRec', root).download = 'lilypad-voz.webm';
        toast('Grabacion lista.');
      };
      recorder.start();
      e.target.textContent = 'Parar';
      toast('Grabando voz...');
    } catch {
      toast('No pude abrir el microfono. Revisa permisos.');
    }
  });
  $('#playRecBtn', root)?.addEventListener('click', () => {
    if (!recordingUrl) return toast('Primero graba algo.');
    const audio = new Audio(recordingUrl);
    audio.volume = +$('#voiceVol', root).value || .8;
    audio.play().catch(() => toast('Toca otra vez para reproducir.'));
  });
}
function bindDraw(root) {
  const canvas = $('#drawCanvas', root);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const history = [];
  const redo = [];
  let drawing = false;
  let tool = 'pen';
  const saveHistory = () => {
    history.push(canvas.toDataURL('image/png'));
    if (history.length > 30) history.shift();
    redo.length = 0;
  };
  const loadImage = src => {
    const img = new Image();
    img.onload = () => { ctx.clearRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height); };
    img.src = src;
  };
  const pos = e => {
    const rect = canvas.getBoundingClientRect();
    const p = e.touches?.[0] || e;
    return { x: (p.clientX - rect.left) * canvas.width / rect.width, y: (p.clientY - rect.top) * canvas.height / rect.height };
  };
  const setupStroke = () => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = +$('#drawSize', root).value || 8;
    ctx.globalAlpha = tool === 'marker' ? 0.35 : 1;
    ctx.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = $('#drawColor', root).value || '#4CAF50';
    if (tool === 'brush') ctx.lineWidth *= 1.8;
  };
  const start = e => {
    e.preventDefault();
    canvas.dataset.drawing = '1';
    saveHistory();
    drawing = true;
    setupStroke();
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = e => {
    if (!drawing) return;
    e.preventDefault();
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const end = () => {
    drawing = false;
    canvas.dataset.drawing = '0';
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointerleave', end);
  canvas.addEventListener('touchstart', start, { passive:false });
  canvas.addEventListener('touchmove', move, { passive:false });
  canvas.addEventListener('touchend', end);
  root.addEventListener('click', e => {
    const toolBtn = e.target.closest('[data-tool]');
    if (toolBtn) {
      tool = toolBtn.dataset.tool;
      root.querySelectorAll('.tool').forEach(btn => btn.classList.toggle('active', btn === toolBtn));
    }
    if (e.target.id === 'fillCanvas') { saveHistory(); ctx.fillStyle = $('#drawColor', root).value; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    if (e.target.id === 'undoDraw' && history.length) { redo.push(canvas.toDataURL('image/png')); loadImage(history.pop()); }
    if (e.target.id === 'redoDraw' && redo.length) { history.push(canvas.toDataURL('image/png')); loadImage(redo.pop()); }
    if (e.target.id === 'shapeDraw') { saveHistory(); ctx.strokeStyle = $('#drawColor', root).value; ctx.lineWidth = +$('#drawSize', root).value || 8; ctx.strokeRect(180, 120, 260, 180); }
    if (e.target.id === 'textDraw') { const text = prompt('Texto'); if (text) { saveHistory(); ctx.fillStyle = $('#drawColor', root).value; ctx.font = '54px Trebuchet MS'; ctx.fillText(text, 90, 120); } }
    if (e.target.id === 'saveDraw') {
      const item = { id:`drawing_${Date.now()}`, name:`Dibujo ${state.drawings.length + 1}`, data:canvas.toDataURL('image/png'), updatedAt:Date.now() };
      state.drawings.unshift(item); store.set('drawings', state.drawings); toast('Dibujo guardado.'); renderOpenApp();
    }
    if (e.target.id === 'shareDraw') {
      const item = { id:`drawing_${Date.now()}`, name:'Dibujo compartido', data:canvas.toDataURL('image/png'), updatedAt:Date.now() };
      state.drawings.unshift(item); store.set('drawings', state.drawings); toast('Dibujo listo para compartir en El Pantano.');
    }
    const open = e.target.closest('[data-open-drawing]');
    if (open) {
      const item = state.drawings.find(d => d.id === open.dataset.openDrawing);
      if (item?.data) loadImage(item.data);
    }
  });
}
function bindApp(id, root) {
  const map = { pond: bindPond, voice: bindVoice, draw: bindDraw, camera: bindCamera, music: bindMusic, notes: bindNotes, files: bindFiles, calendar: bindCalendar, clock: bindClock, browser: bindBrowser, games: bindGames, settings: bindSettings };
  map[id]?.(root);
  if (id === 'clock') updateClockView();
}

function bindPond(root) {
  root.addEventListener('click', async e => {
    if (e.target.id === 'openPondDrawer') $('#pondDrawer', root)?.classList.add('open');
    if (e.target.id === 'closePondDrawer') $('#pondDrawer', root)?.classList.remove('open');
    if (e.target.id === 'pondExit') closeApp();
    const openChat = e.target.closest('[data-open-pond-chat]');
    if (openChat) { store.set('activePondChat', openChat.dataset.openPondChat); renderOpenApp(); }
    if (e.target.id === 'quickKidBtn') {
      const name = `Explorador${Math.floor(Math.random()*9999)}`;
      const data = await api('/api/auth/register', { method:'POST', body:JSON.stringify({ username:name.toLowerCase(), email:`${name.toLowerCase()}@lily.local`, password:'1234', name }) });
      state.me = store.set('me', data.user); state.token = store.set('token', data.token); state.socket?.emit('auth', data.token); await bootstrap(); renderOpenApp();
    }
    if (e.target.id === 'registerBtn') {
      const username = ($('#authUser', root)?.value || '').trim().toLowerCase();
      const password = $('#authPass', root)?.value || '';
      const name = ($('#authName', root)?.value || username || 'Explorador').trim();
      const email = ($('#authEmail', root)?.value || '').trim();
      if (!username || !password) return toast('Pon usuario y contraseña.');
      const data = await api('/api/auth/register', { method:'POST', body:JSON.stringify({ username, email, password, name }) });
      state.me = store.set('me', data.user); state.token = store.set('token', data.token); state.socket?.emit('auth', data.token); await bootstrap(); renderOpenApp();
    }
    if (e.target.id === 'loginBtn') {
      const login = ($('#authUser', root)?.value || '').trim();
      const password = $('#authPass', root)?.value || '';
      const data = await api('/api/auth/login', { method:'POST', body:JSON.stringify({ login, password }) });
      state.me = store.set('me', data.user); state.token = store.set('token', data.token); state.socket?.emit('auth', data.token); await bootstrap(); renderOpenApp();
    }
    if (e.target.id === 'recoverBtn') toast('Pide ayuda a un adulto para recuperar la cuenta.');
    if (e.target.id === 'enableNotify') requestNotifyPermission();
    if (e.target.id === 'saveProfile') {
      const body = { name: $('#profileName', root)?.value || state.me.name, avatar: $('#profileAvatar', root)?.value || state.me.avatar };
      const data = await api('/api/me', { method:'PATCH', body:JSON.stringify(body) });
      state.me = store.set('me', data.user); await bootstrap(); renderOpenApp();
    }
    if (e.target.id === 'publishStory') await publishStory(root);
    const priv = e.target.closest('[data-private-chat]');
    if (priv) { const data = await api('/api/chats', { method:'POST', body:JSON.stringify({ members:[priv.dataset.privateChat], group:false }) }); const chat = data.chat || data; upsertById(state.chats, chat, true); store.set('activePondChat', chat.id); renderOpenApp(); }
    const callUser = e.target.closest('[data-call-user]');
    if (callUser) { await startPondCall(callUser.dataset.callUser); return; }
    if (e.target.id === 'acceptPondCall') { await acceptPondCall(); return; }
    if (e.target.id === 'togglePondVideo') { await togglePondVideo(); return; }
    if (e.target.id === 'togglePondMic') { togglePondMic(); return; }
    if (e.target.id === 'endPondCall') { endPondCall('Llamada finalizada.'); return; }
    if (e.target.id === 'sendPondMsg') await sendPondMessage(root);
    if (e.target.id === 'createPondGroup') {
      const member = $('#pondGroupMember', root)?.value;
      const name = $('#pondGroupName', root)?.value || 'Grupo del pantano';
      const data = await api('/api/chats', { method:'POST', body:JSON.stringify({ name, members: member ? [member] : [], group:true }) });
      const chat = data.chat || data;
      upsertById(state.chats, chat, true); store.set('activePondChat', chat.id); renderOpenApp();
    }
    const delMsg = e.target.closest('[data-delete-message]');
    if (delMsg) { await api(`/api/messages/${delMsg.dataset.deleteMessage}`, { method:'DELETE' }); state.messages = state.messages.filter(m => m.id !== delMsg.dataset.deleteMessage); renderOpenApp(); }
    const delChat = e.target.closest('[data-delete-chat]');
    if (delChat) { await api(`/api/chats/${delChat.dataset.deleteChat}`, { method:'DELETE' }); state.chats = state.chats.filter(c => c.id !== delChat.dataset.deleteChat); store.set('activePondChat', 'chat_general'); renderOpenApp(); }
    const block = e.target.closest('[data-block-user]');
    if (block) { const data = await api(`/api/block/${block.dataset.blockUser}`, { method:'POST' }); state.me = store.set('me', data.me || data.user); renderOpenApp(); }
    const unblock = e.target.closest('[data-unblock-user]');
    if (unblock) { const data = await api(`/api/block/${unblock.dataset.unblockUser}`, { method:'POST' }); state.me = store.set('me', data.me || data.user); renderOpenApp(); }
    const addFriend = e.target.closest('[data-add-friend]');
    if (addFriend) { await api(`/api/friends/request/${addFriend.dataset.addFriend}`, { method:'POST' }); toast('Solicitud enviada.'); await bootstrap(); renderOpenApp(); }
    const acceptFriend = e.target.closest('[data-accept-friend]');
    if (acceptFriend) { await api(`/api/friends/accept/${acceptFriend.dataset.acceptFriend}`, { method:'POST' }); toast('Amigo agregado.'); await bootstrap(); renderOpenApp(); }
    const acceptGame = e.target.closest('[data-accept-game]');
    if (acceptGame) { const data = await api(`/api/game/accept/${acceptGame.dataset.acceptGame}`, { method:'POST' }); toast('Partida aceptada.'); if (data.message) upsertById(state.messages, data.message); if (data.room) store.set('activeGameRoom', data.room); renderOpenApp(); }
    const playRoom = e.target.closest('[data-play-room]');
    if (playRoom) { store.set('activeGameRoom', { id: playRoom.dataset.playRoom, game: playRoom.dataset.playGame, startedAt: Date.now() }); store.set('gamesPage', 1); openApp('games'); }
    const follow = e.target.closest('[data-follow]');
    if (follow) { await api(`/api/follow/${follow.dataset.follow}`, { method:'POST' }); await bootstrap(); renderOpenApp(); }
  });
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'pondMsgText') sendPondMessage(root); });
  setTimeout(() => { const msg = $('#pondMessages', root); if (msg) msg.scrollTop = msg.scrollHeight; }, 30);
}
function gameInviteControls(m, mine) {
  if (!m.gameInvite) return '';
  if (m.gameInvite.accepted) return '<div class="game-invite-card ready"><b>Partida lista</b><span>Ya pueden jugar.</span><button class="soft-btn primary" data-play-room="' + (m.gameInvite.roomId || m.id) + '" data-play-game="' + m.gameInvite.game + '">Jugar</button></div>';
  if (mine) return '<div class="game-invite-card waiting"><b>Esperando respuesta</b><span>La partida empieza cuando tu amigo acepta.</span></div>';
  return '<div class="game-invite-card"><b>Invitación de juego</b><span>La partida no empieza hasta que aceptes.</span><button class="soft-btn primary" data-accept-game="' + m.id + '">Aceptar juego</button></div>';
}

async function sendPondMessage(root) {
  if (!state.me) return toast('Primero entra al pantano.');
  const chatId = store.get('activePondChat', 'chat_general');
  const textEl = $('#pondMsgText', root);
  const imageEl = $('#pondMsgImage', root);
  const text = textEl?.value?.trim() || '';
  const file = imageEl?.files?.[0];
  if (!text && !file) return;
  const button = $('#sendPondMsg', root);
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    const image = file ? await imageFileToData(file) : '';
    const data = await api(`/api/chats/${chatId}/messages`, { method:'POST', body:JSON.stringify({ text, image }) });
    upsertById(state.messages, data.message || data);
    if (textEl) textEl.value = '';
    if (imageEl) imageEl.value = '';
    sound(620, .08, 'triangle');
    renderOpenApp();
  } catch (err) { toast(err.message); }
  finally { if (button) button.disabled = false; }
}
async function publishStory(root) {
  if (!state.me) return toast('Primero crea tu cuenta.');
  const textEl = $('#storyText', root);
  const fileEl = $('#storyImage', root);
  const text = textEl?.value?.trim() || '';
  const file = fileEl?.files?.[0];
  if (!text && !file) return toast('Escribe algo o elige una foto.');
  const image = file ? await imageFileToData(file) : '';
  const post = await api('/api/posts', { method:'POST', body:JSON.stringify({ text, image, story:true }) });
  upsertById(state.posts, post, true);
  toast('Historia subida por 24 horas.');
  renderOpenApp();
}

function bindCamera(root) {
  let stream = null;
  let facing = 'user';
  const video = $('#camVideo', root);
  const canvas = $('#camCanvas', root);
  const filter = $('#camFilter', root);
  const stop = () => { stream?.getTracks?.().forEach(t => t.stop()); stream = null; };
  const start = async () => {
    try {
      stop();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
      video.srcObject = stream;
      await video.play();
      toast('Cámara lista.');
    } catch {
      toast('No pude abrir la cámara. Puedes subir una foto.');
    }
  };
  $('#startCam', root).onclick = start;
  $('#switchCam', root).onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; start(); };
  filter.onchange = () => { video.style.filter = filter.value; canvas.style.filter = filter.value; };
  $('#snapCam', root).onclick = () => {
    if (!video.videoWidth) return toast('Abre la cámara primero.');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.filter = filter.value;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.classList.remove('hidden');
    sound(760, .08, 'triangle');
  };
  $('#uploadImage', root).onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => { canvas.width = img.width; canvas.height = img.height; canvas.getContext('2d').drawImage(img, 0, 0); canvas.classList.remove('hidden'); };
    img.src = await imageFileToData(file);
  };
  $('#saveCam', root).onclick = () => {
    if (canvas.classList.contains('hidden')) return toast('Toma o sube una foto primero.');
    const data = canvas.toDataURL('image/png');
    state.files.unshift({ id:`photo_${Date.now()}`, label:'Foto del pantano', kind:'foto', data, updatedAt:Date.now() });
    store.set('files', state.files);
    toast('Foto guardada en Archivos.');
  };
}

function bindMusic(root) {
  const player = $('#player', root);
  root.addEventListener('click', e => {
    const toneButton = e.target.closest('[data-tone]');
    const trackButton = e.target.closest('[data-track]');
    if (toneButton) { playAmbient(toneButton.dataset.tone, root); updateNotch(); }
    if (e.target.id === 'stopTone') { stopAmbient(root); updateNotch(); }
    if (trackButton) { stopAmbient(root); player.src = trackButton.dataset.track; player.play(); updateNotch('Música sonando', 'music'); }
  });
  player?.addEventListener('play', () => updateNotch('Música sonando', 'music'));
  player?.addEventListener('pause', () => updateNotch());
  $('#musicFile', root).onchange = e => { $('#playlist', root).innerHTML = [...e.target.files].map(f => `<button class="soft-btn" data-track="${URL.createObjectURL(f)}">${f.name}</button>`).join(''); };
  $('#musicVol', root).oninput = e => {
    const volume = +e.target.value;
    player.volume = volume;
    state.settings.volume = volume;
    if (state.ambient?.gain) state.ambient.gain.gain.setTargetAtTime(Math.max(0.0001, volume), state.ambient.ctx.currentTime, 0.08);
    store.set('settings', state.settings);
  };
}

function stopAmbient(root) {
  if (state.ambient) {
    state.ambient.stop();
    state.ambient = null;
    state.audio = null;
  }
  const now = root && $('#musicNow', root);
  if (now) now.textContent = 'Elige un sonido suave del pantano.';
  root?.querySelectorAll('.sound-card.active').forEach(btn => btn.classList.remove('active'));
}

function playTone(kind) {
  playAmbient(kind);
}

function playAmbient(kind = 'nature', root) {
  const ctx = getAudioContext();
  if (!ctx) return;
  stopAmbient(root);
  const volume = Number.isFinite(+state.settings.volume) ? +state.settings.volume : 0.7;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, ctx.currentTime);
  master.gain.exponentialRampToValueAtTime(Math.max(0.02, volume * 0.42), ctx.currentTime + 0.45);
  master.connect(ctx.destination);
  const sources = [];
  const timers = [];
  const cleanup = [];
  const ambient = {
    ctx,
    gain: master,
    stop() {
      timers.forEach(clearInterval);
      try { master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08); } catch {}
      sources.forEach(source => { try { source.stop(ctx.currentTime + 0.12); } catch {} });
      setTimeout(() => cleanup.forEach(fn => { try { fn(); } catch {} }), 220);
    }
  };
  state.ambient = ambient;
  state.audio = { pause: () => stopAmbient(root) };

  const makeNoise = seconds => {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  };
  const loopNoise = (buffer, chain) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    let node = source;
    chain.forEach(next => { node.connect(next); node = next; });
    node.connect(master);
    source.start();
    sources.push(source);
    cleanup.push(() => source.disconnect());
  };
  const pulse = (freq, type, length, level, destination = master) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(level, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + length);
    osc.connect(gain).connect(destination);
    osc.start();
    osc.stop(ctx.currentTime + length + 0.04);
    cleanup.push(() => { osc.disconnect(); gain.disconnect(); });
  };
  const schedule = (fn, min, max) => {
    fn();
    const id = setInterval(fn, min + Math.random() * (max - min));
    timers.push(id);
  };

  const noise = makeNoise(4);
  if (kind === 'rain') {
    const high = ctx.createBiquadFilter();
    const soft = ctx.createBiquadFilter();
    const rainGain = ctx.createGain();
    high.type = 'highpass'; high.frequency.value = 900;
    soft.type = 'lowpass'; soft.frequency.value = 5200; soft.Q.value = 0.5;
    rainGain.gain.value = 0.32;
    loopNoise(noise, [high, soft, rainGain]);
    const drops = ctx.createGain(); drops.gain.value = 0.12; drops.connect(master); cleanup.push(() => drops.disconnect());
    schedule(() => pulse(1200 + Math.random() * 900, 'sine', 0.07, 0.035, drops), 420, 950);
  } else if (kind === 'frog') {
    const low = ctx.createBiquadFilter();
    const bed = ctx.createGain();
    low.type = 'lowpass'; low.frequency.value = 650;
    bed.gain.value = 0.12;
    loopNoise(noise, [low, bed]);
    schedule(() => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150 + Math.random() * 45, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(72 + Math.random() * 20, ctx.currentTime + 0.32);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.38);
      osc.connect(gain).connect(master);
      osc.start(); osc.stop(ctx.currentTime + 0.42);
      cleanup.push(() => { osc.disconnect(); gain.disconnect(); });
    }, 1200, 2600);
  } else if (kind === 'night') {
    const hush = ctx.createBiquadFilter();
    const hushGain = ctx.createGain();
    hush.type = 'bandpass'; hush.frequency.value = 2200; hush.Q.value = 0.65;
    hushGain.gain.value = 0.08;
    loopNoise(noise, [hush, hushGain]);
    schedule(() => pulse(4200 + Math.random() * 900, 'triangle', 0.055, 0.025), 180, 360);
    schedule(() => pulse(520 + Math.random() * 120, 'sine', 0.8, 0.035), 3000, 5200);
  } else {
    const breeze = ctx.createBiquadFilter();
    const breezeGain = ctx.createGain();
    breeze.type = 'lowpass'; breeze.frequency.value = 1500;
    breezeGain.gain.value = 0.1;
    loopNoise(noise, [breeze, breezeGain]);
    schedule(() => {
      const start = 760 + Math.random() * 700;
      pulse(start, 'sine', 0.12, 0.045);
      setTimeout(() => pulse(start * 1.35, 'sine', 0.1, 0.035), 120);
    }, 1600, 3600);
    schedule(() => pulse(220 + Math.random() * 80, 'triangle', 1.6, 0.025), 2400, 4600);
  }

  const labels = { rain: 'Suena lluvia suave.', frog: 'Suenan ranas felices.', nature: 'Suena naturaleza tranquila.', night: 'Suena la noche del estanque.' };
  const now = root && $('#musicNow', root);
  if (now) now.textContent = labels[kind] || labels.nature;
  root?.querySelectorAll('.sound-card').forEach(btn => btn.classList.toggle('active', btn.dataset.tone === kind));
}

function notes() {
  return `<div class="stack"><section class="panel stack"><input id="noteTitle" placeholder="Título"><textarea id="noteText" placeholder="Escribe tu nota"></textarea><div class="row"><input id="noteColor" type="color" value="#dff8e3" style="width:72px"><input id="noteFolder" placeholder="Carpeta"><label class="chip"><input id="notePinned" type="checkbox"> Fijar</label><button class="soft-btn primary" id="saveNote">Guardar</button></div></section><section class="stack">${state.notes.map(n => `<article class="note" style="background:${escapeHtml(n.color || '#fff')}"><h3>${escapeHtml(n.title || 'Nota')}</h3><p>${escapeHtml(n.text || '')}</p><small>${escapeHtml(n.folder || 'Notas')}</small><button class="soft-btn" data-del-note="${n.id}">Eliminar</button></article>`).join('') || '<div class="empty-chat">No hay notas todavía.</div>'}</section></div>`;
}

function fileItems() {
  return [
    ...state.drawings.map(x => ({ ...x, kind:'Dibujo', label:x.name || 'Dibujo', preview:x.data || x.image || '' })),
    ...state.notes.map(x => ({ ...x, kind:'Nota', label:x.title || 'Nota', preview:x.text || '' })),
    ...(state.files || []).map(x => ({ ...x, kind:x.type?.startsWith('image/') ? 'Foto' : 'Archivo', label:x.name || 'Archivo', preview:x.url || x.data || '' }))
  ];
}
function findFileItem(id) { return fileItems().find(item => item.id === id); }
function renderFilePreview(item) {
  if (!item) return '<section class="file-preview empty-chat">Toca un archivo para verlo.</section>';
  const isImage = item.kind === 'Dibujo' || item.kind === 'Foto' || /^data:image|.(png|jpg|jpeg|gif|webp)$/i.test(item.preview || '');
  return '<section class="file-preview panel"><div class="row"><button class="soft-btn" id="closeFilePreview">Volver</button><b class="grow">' + escapeHtml(item.label) + '</b><span class="chip">' + escapeHtml(item.kind) + '</span></div>' + (isImage && item.preview ? '<img src="' + escapeHtml(item.preview) + '" alt="' + escapeHtml(item.label) + '">' : '<article class="file-text-view">' + escapeHtml(item.preview || item.text || 'Sin contenido') + '</article>') + '</section>';
}
function files() {
  const items = fileItems();
  const selected = findFileItem(store.get('activeFilePreview'));
  return `<div class="files-app"><section class="files-list panel"><h3>Archivos del pantano</h3><input id="fileSearch" placeholder="Buscar">${items.map(item => `<div class="file-item row" data-open-file="${item.id}"><b class="grow">${escapeHtml(item.label)}</b><span class="chip">${item.kind}</span><button class="soft-btn" data-rename-file="${item.id}">Renombrar</button><button class="soft-btn danger-mini" data-del-file="${item.id}">Eliminar</button></div>`).join('') || '<div class="empty-chat">Tus dibujos, fotos y notas aparecerán aquí.</div>'}</section>${renderFilePreview(selected)}</div>`;
}

function calendar() {
  const today = new Date().toISOString().slice(0,10);
  const upcoming = [...state.events].sort((a,b) => `${a.date || ''} ${a.time || ''}`.localeCompare(`${b.date || ''} ${b.time || ''}`));
  return `<div class="stack"><section class="panel stack"><h3>Calendario</h3><div class="row"><input id="eventTitle" placeholder="Evento o cumpleaños"><input id="eventDate" type="date" value="${today}"><input id="eventTime" type="time"><button class="soft-btn primary" id="saveEvent">Guardar</button></div></section><section class="stack">${upcoming.map(ev => `<article class="post"><b>${escapeHtml(ev.title || 'Evento')}</b><p>${escapeHtml(ev.date || '')} ${escapeHtml(ev.time || '')}</p><button class="soft-btn" data-del-event="${ev.id}">Eliminar</button></article>`).join('') || '<div class="empty-chat">No hay eventos. Agrega uno y el notch avisara 40 minutos antes.</div>'}</section></div>`;
}

const gameCatalog = [
  { id:'memory', icon:'M', name:'Memoria' },
  { id:'lilyjump', icon:'J', name:'Saltos Lily' },
  { id:'fly', icon:'F', name:'Atrapa' },
  { id:'piano', icon:'P', name:'Piano' },
  { id:'simon', icon:'S', name:'Simon Dice' },
  { id:'ttt', icon:'3', name:'Tres en raya' },
  { id:'reflex', icon:'R', name:'Reflejos' }
];

const gameRuntime = {
  memoryFirst:null,
  memoryLock:false,
  memoryScore:0,
  tttBoard:Array(9).fill(''),
  flyScore:0,
  flyTimer:null,
  reflexTimer:null,
  reflexStart:0,
  simon:[],
  simonInput:[],
  lilyJump:null,
  hillCar:null
};

function scoreFor(id) {
  return state.scores?.[id] || 0;
}

function saveGameScore(id, score) {
  state.scores = { ...(state.scores || {}), [id]: score };
  store.set('scores', state.scores);
}

function clearGameTimers() {
  clearInterval(gameRuntime.flyTimer);
  clearTimeout(gameRuntime.reflexTimer);
  if (gameRuntime.hillCar?.timer) clearInterval(gameRuntime.hillCar.timer);
}

function renderGame(id) {
  if (id === 'gamehub') return gamehub();
  if (id === 'memory') {
    const vals = ['&#128056;','&#127807;','&#128027;','&#129419;','&#128056;','&#127807;','&#128027;','&#129419;'].sort(() => Math.random() - .5);
    gameRuntime.memoryFirst = null; gameRuntime.memoryLock = false; gameRuntime.memoryScore = 0;
    return `<div class="play-card"><header><h2>Memoria</h2><span>Record ${scoreFor('memory')}</span></header><div class="memory-play">${vals.map((v,i)=>`<button class="game-tile memory-card" data-memory-index="${i}" data-memory-value="${v}">?</button>`).join('')}</div><div class="game-status" id="gameStatus">Busca parejas.</div><button class="soft-btn" data-restart-game="memory">Reiniciar</button></div>`;
  }
  if (id === 'lilyjump') {
    gameRuntime.lilyJump = { pos:1, coins:0, lives:3, pads: Array.from({length:15},(_,i)=> i % 4 === 3 ? 'coin' : 'pad') };
    return '<div class="play-card"><header><h2>Ranita saltarina</h2><span>Record ' + scoreFor('lilyjump') + '</span></header><div class="frog-hop" id="frogHop">' + gameRuntime.lilyJump.pads.map((p,i)=>'<button class="hop-pad ' + p + '" data-hop="' + i + '">' + (i === 1 ? '&#128056;' : p === 'coin' ? '&#129689;' : '') + '</button>').join('') + '</div><div class="game-status" id="gameStatus">Toca cualquier nenúfar. Junta monedas y llega al final.</div><button class="soft-btn" data-restart-game="lilyjump">Reiniciar</button></div>';
  }
  if (id === 'fly') {
    return `<div class="play-card"><header><h2>Atrapa</h2><span>Record ${scoreFor('fly')}</span></header><div class="fly-play" id="flyPlay"><button class="fly" id="flyBug">TOCA</button></div><div class="game-status" id="gameStatus">Toca empezar.</div><button class="soft-btn primary" id="startFly">Empezar</button></div>`;
  }
  if (id === 'piano') {
    const notes = [262,294,330,349,392,440,494,523];
    return `<div class="play-card"><header><h2>Piano</h2><span>Sonido real</span></header><div class="piano-play">${notes.map((n,i)=>`<button class="piano-key" data-piano="${n}">${['Do','Re','Mi','Fa','Sol','La','Si','Do'][i]}</button>`).join('')}</div><div class="game-status" id="gameStatus">Toca una tecla.</div><button class="soft-btn" data-restart-game="piano">Limpiar</button></div>`;
  }
  if (id === 'simon') {
    gameRuntime.simon = []; gameRuntime.simonInput = [];
    return `<div class="play-card"><header><h2>Simon</h2><span>Record ${scoreFor('simon')}</span></header><div class="simon-play">${['green','blue','yellow','pink'].map(c=>`<button class="simon-pad ${c}" data-simon="${c}"></button>`).join('')}</div><div class="game-status" id="gameStatus">Mira y repite.</div><button class="soft-btn primary" id="startSimon">Empezar</button></div>`;
  }
  if (id === 'ttt') {
    gameRuntime.tttBoard = Array(9).fill(''); gameRuntime.tttOver = false;
    return `<div class="play-card"><header><h2>Tres en raya</h2><span>Record ${scoreFor('ttt')}</span></header><div class="ttt-play">${Array.from({length:9},(_,i)=>`<button class="game-tile" data-ttt="${i}"></button>`).join('')}</div><div class="game-status" id="gameStatus">Tu turno: X</div><button class="soft-btn" data-restart-game="ttt">Nueva ronda</button></div>`;
  }
  return `<div class="play-card"><header><h2>Reflejos</h2><span>Mejor ${scoreFor('reflex') || '--'} ms</span></header><button class="reflex-pad" id="reflexPad">Listo</button><div class="game-status" id="gameStatus">Espera el verde.</div><button class="soft-btn primary" id="startReflex">Empezar</button></div>`;
}
function games() {
  const active = store.get('activeGame', 'memory');
  const page = +store.get('gamesPage', 0);
  return `<div class="games-carousel" data-games-page="${page}">
    <div class="games-pages" style="transform:translateX(${page ? '-50%' : '0'})">
      <section class="games-page local-page">
        <div class="games-shell"><aside class="games-menu"><h2>Juegos</h2><p class="kid-help">Desliza para Zona online.</p><div class="game-picker">${gameCatalog.map(g => `<button class="game-pick ${active === g.id ? 'active' : ''}" data-game="${g.id}"><span>${g.icon}</span><b>${g.name}</b><small>Record ${scoreFor(g.id) || 0}</small></button>`).join('')}</div></aside><section class="game-stage" id="gameArea">${renderGame(active)}</section></div>
      </section>
      <section class="games-page online-page">${gamehub()}</section>
    </div>
  </div>`;
}
function browser() {
  const current = store.get('browserCurrent', 'https://www.google.com/search?igu=1&q=Lilypad+OS&safe=active');
  const history = store.get('browserHistory', []);
  return `<div class="browser-app stack">
    <div class="browser-toolbar row panel"><b class="browser-brand">RIBBIT</b><button class="soft-btn" id="browserBack">Atrás</button><input id="browserAddress" class="grow" value="${escapeHtml(current)}" placeholder="Buscar en Google o escribir web"><button class="soft-btn primary" id="browserGo">Ir</button><button class="soft-btn" id="browserHome">Google</button><button class="soft-btn blue" id="browserExternal">Abrir afuera</button></div>
    <div class="browser-shell"><iframe id="browserFrame" src="${escapeHtml(browserFrameUrl(current))}" referrerpolicy="no-referrer"></iframe><div class="browser-note show" id="browserNote"><b>Si una página no carga, ábrela afuera.</b><button class="soft-btn blue" id="browserOpenBlocked">Abrir afuera</button></div></div>
    <div class="browser-chips row"><button class="chip" data-browser-url="https://www.google.com/search?igu=1&q=ranas+para+ninos&safe=active">Google</button><button class="chip" data-browser-url="https://www.wikipedia.org/">Wikipedia</button><button class="chip" data-browser-url="https://www.youtube.com/kids/">YouTube Kids</button>${history.slice(0,4).map(h => `<button class="chip" data-browser-url="${escapeHtml(h)}">${escapeHtml(h.replace(/^https?:\/\//,''))}</button>`).join('')}</div>
  </div>`;
}
function clock() {
  return `<div class="clock-app stack">
    <button class="clock-full" id="clockFull"><span id="clockDigital"></span><small id="clockDate"></small></button>
    <section class="clock-tools">
      <div class="panel clock-tool"><h3>Temporizador</h3><b id="timerReadout">00:00:00</b><div class="row"><input id="timerMinutes" type="number" min="1" value="5"><button class="soft-btn primary" id="startTimer">Iniciar</button><button class="soft-btn" id="stopTimer">Parar</button></div></div>
      <div class="panel clock-tool"><h3>Cronómetro</h3><b id="stopwatchReadout">00:00:00</b><div class="row"><button class="soft-btn primary" id="startStopwatch">Iniciar</button><button class="soft-btn" id="pauseStopwatch">Pausar</button><button class="soft-btn" id="resetStopwatch">Cero</button></div></div>
      <div class="panel clock-tool"><h3>Alarma</h3><b id="alarmReadout">Sin alarma</b><div class="row"><input id="alarmTime" type="time"><button class="soft-btn primary" id="setAlarm">Guardar</button><button class="soft-btn" id="clearAlarm">Quitar</button></div></div>
    </section>
  </div>`;
}

function settings() {
  return `<div class="settings-app stack">
    <section class="panel stack"><h3>Ajustes que sí cambian la app</h3>
      <label class="setting-row">Modo oscuro <input id="darkMode" type="checkbox" ${state.settings.dark ? 'checked' : ''}></label>
      <label class="setting-row">Volumen <input id="setVolume" type="range" min="0" max="1" step=".05" value="${state.settings.volume}"></label>
      <label class="setting-row">Brillo <input id="setBright" type="range" min=".45" max="1.25" step=".05" value="${state.settings.brightness}"></label>
      <label class="setting-row">Tamaño de iconos <input id="setIconSize" type="range" min="68" max="118" step="2" value="${state.settings.iconSize}"></label>
      <label class="setting-row">Modo de presentación <select id="setPresentation"><option value="classic" ${state.settings.presentation !== 'linear' ? 'selected' : ''}>Clásico</option><option value="linear" ${state.settings.presentation === 'linear' ? 'selected' : ''}>Lineal</option></select></label>
      <label class="setting-row">Animaciones <input id="setAnimations" type="checkbox" ${state.settings.animations ? 'checked' : ''}></label>
      <label class="setting-row">Fondo <select id="setBg"><option value="pond" ${state.settings.background === 'pond' ? 'selected' : ''}>Estanque</option><option value="blue" ${state.settings.background === 'blue' ? 'selected' : ''}>Azul limpio</option><option value="green" ${state.settings.background === 'green' ? 'selected' : ''}>Verde suave</option></select></label><label class="setting-row">Sonido de llamada <select id="setCallTone"><option value="frogloop" ${state.settings.callTone !== 'crickets' && state.settings.callTone !== 'flybuzz' ? 'selected' : ''}>Croar alegre continuo</option><option value="crickets" ${state.settings.callTone === 'crickets' ? 'selected' : ''}>Grillos cantando</option><option value="flybuzz" ${state.settings.callTone === 'flybuzz' ? 'selected' : ''}>Zumbido de mosca melódico</option></select></label><label class="setting-row">Sonido de notificación <select id="setNotifyTone"><option value="frog2" ${state.settings.notifyTone !== 'ding' && state.settings.notifyTone !== 'trumpets' ? 'selected' : ''}>2 croares de rana</option><option value="ding" ${state.settings.notifyTone === 'ding' ? 'selected' : ''}>Ding</option><option value="trumpets" ${state.settings.notifyTone === 'trumpets' ? 'selected' : ''}>4 trompetas</option></select></label>
    </section>
    <section class="panel stack parent-link-panel">
      <h3>Vinculación de control parental</h3>
      <p class="kid-help">Para escribir el código, primero introduce la contraseña de Lily Control.</p>
      <div class="row" id="parentPasswordGate"><input id="parentControlPassword" type="password" placeholder="Contraseña parental"><button class="soft-btn primary" id="unlockParentLink">Abrir</button></div>
      <div class="row hidden" id="parentCodeZone"><input id="parentLinkCode" inputmode="numeric" maxlength="6" placeholder="123456"><button class="soft-btn primary" id="linkParentControl">Vincular</button></div>
      <small id="parentLinkState">${state.parentControl?.linked ? 'Esta Lilypad ya está vinculada.' : 'Sin vincular.'}</small>
    </section>
    <section class="panel row"><button class="soft-btn primary" id="askPerms">Permisos micro/cámara</button><button class="soft-btn" id="testSound">Probar sonido</button><button class="soft-btn warn" id="resetSettings">Restaurar</button><button class="soft-btn" id="logoutBtn">Cerrar sesión</button></section>
  </div>`;
}
function gamehub() {
  if (!state.me) return requireAccount();
  const friends = state.users.filter(u => (state.me.friends || []).includes(u.id));
  const onlineGames = [{ id:'turtlecoins', icon:'&#128034;', name:'Tortuguitas monedas', desc:'1 minuto. Gana quien recoge mas monedas.' },{ id:'pondrace', icon:'&#127937;', name:'Carrera de nenufares', desc:'Saltos rapidos hasta la meta.' },{ id:'bugdash', icon:'&#10024;', name:'Bichitos brillantes', desc:'Atrapa luces antes que tu amigo.' }];
  const room = store.get('activeGameRoom');
  return '<div class="gamehub-app"><section class="gamehub-hero"><h2>Zona de Juegos</h2><p>Las partidas empiezan solo cuando un amigo acepta la invitación.</p>' + (room ? '<div class="online-play-panel"><b>Partida lista: ' + escapeHtml(room.game || 'juego') + '</b><button class="big-action" data-start-online-game="' + escapeHtml(room.game || 'turtlecoins') + '">Jugar ahora</button></div>' : '') + '</section><section class="gamehub-grid">' + onlineGames.map(g => '<article class="gamehub-card"><span>' + g.icon + '</span><h3>' + g.name + '</h3><p>' + g.desc + '</p><select data-invite-player="' + g.id + '"><option value="">Elegir amigo</option>' + friends.map(f => '<option value="' + f.id + '">' + escapeHtml(f.name) + '</option>').join('') + '</select><button class="big-action" data-send-game-invite="' + g.id + '">Invitar</button></article>').join('') + '</section>' + (friends.length ? '' : '<section class="panel"><b>Primero agrega amigos en El Pantano.</b></section>') + '</div>';
}
async function sendGameHubInvite(btn, root) {
  const game = btn.dataset.sendGameInvite;
  const select = $('[data-invite-player="' + game + '"]', root);
  const to = select?.value;
  if (!to) return toast('Elige un amigo.');
  const data = await api('/api/game/invite', { method:'POST', body:JSON.stringify({ toUserId: to, game }) });
  toast('Invitación enviada. Espera a que tu amigo acepte.');
  if (data.chat) upsertById(state.chats, data.chat, true);
  if (data.message) upsertById(state.messages, data.message, true);
}
function bindNotes(root) {
  $('#saveNote', root).onclick = () => {
    const item = { id:`note_${Date.now()}`, title:$('#noteTitle').value || 'Nota', text:$('#noteText').value, color:$('#noteColor').value, folder:$('#noteFolder').value, pinned:$('#notePinned').checked, updatedAt:Date.now() };
    state.notes.unshift(item); store.set('notes', state.notes); if (state.me) api('/api/sync/notes', { method:'POST', body:JSON.stringify(item) }).catch(()=>{}); renderOpenApp();
  };
  root.addEventListener('click', e => { if (e.target.dataset.delNote) { state.notes = state.notes.filter(n => n.id !== e.target.dataset.delNote); store.set('notes', state.notes); renderOpenApp(); } });
}

function bindFiles(root) {
  root.addEventListener('click', e => {
    const open = e.target.closest('[data-open-file]');
    const id = e.target.dataset.delFile || e.target.dataset.renameFile;
    if (!id && open) { store.set('activeFilePreview', open.dataset.openFile); renderOpenApp(); return; }
    if (e.target.id === 'closeFilePreview') { store.set('activeFilePreview', null); renderOpenApp(); return; }
    if (!id) return;
    if (e.target.dataset.renameFile) {
      const name = prompt('Nuevo nombre');
      [...state.drawings, ...state.notes, ...(state.files||[])].forEach(x => { if (x.id === id) x.name = x.title = name || x.name || x.title; });
    } else {
      state.drawings = state.drawings.filter(x => x.id !== id); state.notes = state.notes.filter(x => x.id !== id); state.files = (state.files||[]).filter(x => x.id !== id);
    }
    store.set('drawings', state.drawings); store.set('notes', state.notes); store.set('files', state.files); renderOpenApp();
  });
}

function bindCalendar(root) {
  $('#saveEvent', root).onclick = () => { state.events.unshift({ id:`event_${Date.now()}`, title:$('#eventTitle').value, date:$('#eventDate').value, time:$('#eventTime').value, updatedAt:Date.now() }); store.set('events', state.events); renderOpenApp(); };
  root.addEventListener('click', e => { if (e.target.dataset.delEvent) { state.events = state.events.filter(x => x.id !== e.target.dataset.delEvent); store.set('events', state.events); renderOpenApp(); } });
}

function bindClock(root) {
  $('#clockFull', root)?.addEventListener('click', showTimeOverlay);
  $('#startTimer', root)?.addEventListener('click', () => {
    const mins = Math.max(1, +$('#timerMinutes', root).value || 1);
    state.timerEnd = Date.now() + mins * 60000;
    store.set('timerEnd', state.timerEnd);
    sound(620, .08, 'triangle');
    updateClockView(); updateNotch();
  });
  $('#stopTimer', root)?.addEventListener('click', () => { state.timerEnd = null; store.set('timerEnd', null); updateClockView(); updateNotch(); });
  $('#startStopwatch', root)?.addEventListener('click', () => { if (!state.stopwatch.running) state.stopwatch = { ...state.stopwatch, running:true, startedAt:Date.now() }; store.set('stopwatch', state.stopwatch); updateNotch(); });
  $('#pauseStopwatch', root)?.addEventListener('click', () => { if (state.stopwatch.running) state.stopwatch = { running:false, elapsed:stopwatchMs(), startedAt:0 }; store.set('stopwatch', state.stopwatch); updateNotch(); });
  $('#resetStopwatch', root)?.addEventListener('click', () => { state.stopwatch = { running:false, startedAt:0, elapsed:0 }; store.set('stopwatch', state.stopwatch); updateClockView(); updateNotch(); });
  $('#setAlarm', root)?.addEventListener('click', () => {
    const value = $('#alarmTime', root).value;
    if (!value) return toast('Elige una hora.');
    const [h,m] = value.split(':').map(Number);
    const at = new Date(); at.setHours(h, m, 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    state.alarmAt = at.getTime(); store.set('alarmAt', state.alarmAt); sound(620, .08, 'triangle'); updateClockView(); updateNotch();
  });
  $('#clearAlarm', root)?.addEventListener('click', () => { state.alarmAt = null; store.set('alarmAt', null); updateClockView(); updateNotch(); });
}

function normalizeBrowserUrl(value) {
  const text = String(value || '').trim();
  if (!text) return 'https://www.google.com/search?igu=1&q=Lilypad+OS&safe=active';
  if (text.toLowerCase().startsWith('http://') || text.toLowerCase().startsWith('https://')) {
    try {
      const url = new URL(text);
      if (url.hostname.includes('google.') && url.pathname.startsWith('/search')) {
        url.searchParams.set('igu', '1');
        if (!url.searchParams.has('safe')) url.searchParams.set('safe', 'active');
        return url.toString();
      }
    } catch {}
    return text;
  }
  const looksLikeDomain = /^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(text);
  if (looksLikeDomain) return 'https://' + text;
  return 'https://www.google.com/search?igu=1&q=' + encodeURIComponent(text) + '&safe=active';
}
function browserFrameUrl(url) {
  const finalUrl = normalizeBrowserUrl(url);
  try {
    const parsed = new URL(finalUrl);
    if (parsed.hostname.includes('google.') && parsed.pathname.startsWith('/search')) return finalUrl;
    return '/api/browser?url=' + encodeURIComponent(finalUrl);
  } catch {
    return finalUrl;
  }
}
function setBrowserUrl(url) {
  const finalUrl = normalizeBrowserUrl(url);
  store.set('browserCurrent', finalUrl);
  const history = store.get('browserHistory', []).filter(item => item !== finalUrl);
  history.unshift(finalUrl);
  store.set('browserHistory', history.slice(0, 20));
  const frame = $('#browserFrame');
  const address = $('#browserAddress');
  if (address) address.value = finalUrl;
  if (frame) frame.src = browserFrameUrl(finalUrl);
}

function bindBrowser(root) {
  const address = $('#browserAddress', root);
  const frame = $('#browserFrame', root);
  const note = $('#browserNote', root);
  const go = () => setBrowserUrl(address.value);
  const openExternal = () => window.open(normalizeBrowserUrl(address.value), '_blank', 'noopener,noreferrer');
  $('#browserGo', root)?.addEventListener('click', go);
  address?.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  $('#browserHome', root)?.addEventListener('click', () => setBrowserUrl('https://www.google.com/search?igu=1&q=Lilypad+OS&safe=active'));
  $('#browserBack', root)?.addEventListener('click', () => {
    const history = store.get('browserHistory', []);
    if (history[1]) setBrowserUrl(history[1]);
  });
  $('#browserExternal', root)?.addEventListener('click', openExternal);
  $('#browserOpenBlocked', root)?.addEventListener('click', openExternal);
  frame?.addEventListener('load', () => note?.classList.add('show'));
  root.addEventListener('click', e => {
    const url = e.target.dataset.browserUrl;
    if (url) setBrowserUrl(url);
  });
}

function bindGames(root) {
  bindGamesCarousel(root);
  root.addEventListener('click', e => {
    const tab = e.target.closest('[data-games-tab]');
    if (tab) { store.set('gamesPage', +tab.dataset.gamesTab); renderOpenApp(); return; }
    const pick = e.target.closest('[data-game]');
    if (pick) {
      clearGameTimers();
      store.set('activeGame', pick.dataset.game);
      renderOpenApp();
      return;
    }
    const restart = e.target.dataset.restartGame;
    if (restart) {
      clearGameTimers();
      $('#gameArea', root).innerHTML = renderGame(restart);
      return;
    }
    if (e.target.dataset.piano) {
      const ok = sound(+e.target.dataset.piano, .28, 'triangle');
      setGameStatus(root, ok ? `Sonando: ${e.target.textContent}` : 'Toca de nuevo para activar audio.');
      e.target.classList.add('hit');
      setTimeout(() => e.target.classList.remove('hit'), 130);
      return;
    }
    if (e.target.dataset.memoryIndex) handleMemory(e.target, root);
    if (e.target.dataset.ttt !== undefined) handleTtt(e.target, root);
    if (e.target.dataset.hop !== undefined) handleLilyJump(e.target, root);
    if (e.target.id === 'startFly') startFly(root);
    if (e.target.id === 'flyBug') hitFly(root);
    if (e.target.id === 'startReflex') startReflex(root);
    if (e.target.id === 'reflexPad') hitReflex(root);
    if (e.target.id === 'startSimon') startSimon(root);
    if (e.target.dataset.simon) hitSimon(e.target.dataset.simon, root);
    const inviteBtn = e.target.closest('[data-send-game-invite]');
    if (inviteBtn) return sendGameHubInvite(inviteBtn, root);
    const startOnline = e.target.closest('[data-start-online-game]');
    if (startOnline) { const game = startOnline.dataset.startOnlineGame; $('#gameArea', root)?.insertAdjacentHTML('beforeend', ''); toast('Juego listo: ' + game); renderOnlineMiniGame(root, game); return; }
  });
}

function handleLilyJump(tile, root) {
  const idx = +tile.dataset.hop;
  const run = gameRuntime.lilyJump;
  if (!run) return;
  if (Math.abs(idx - run.pos) > 4) { setGameStatus(root, 'Buen salto. La ranita puede llegar.'); }
  run.pos = idx;
  if (run.pads[idx] === 'coin') { run.coins++; run.pads[idx] = 'pad'; sound(880,.08,'triangle'); } else sound(520,.05,'sine');
  root.querySelectorAll('.hop-pad').forEach((p,i) => { p.innerHTML = i === run.pos ? '&#128056;' : run.pads[i] === 'coin' ? '&#129689;' : ''; p.classList.toggle('active', i === run.pos); p.classList.remove('frog-jump'); if (i === run.pos) { void p.offsetWidth; p.classList.add('frog-jump'); } });
  if (idx === run.pads.length - 1) { saveGameScore('lilyjump', Math.max(scoreFor('lilyjump'), run.coins)); setGameStatus(root, 'Llegaste. Monedas: ' + run.coins); }
  else setGameStatus(root, 'Monedas: ' + run.coins + '. Vidas: ' + run.lives);
}



function renderOnlineMiniGame(root, game) {
  const page = $('.online-page', root) || root;
  const label = game === 'turtlecoins' ? 'Tortuguitas monedas' : game === 'pondrace' ? 'Carrera de nenufares' : 'Bichitos brillantes';
  page.innerHTML = '<div class="online-arena"><h2>' + label + '</h2><p>Partida iniciada. En esta version ya se sincroniza la invitacion y la entrada.</p><div class="turtle-arena"><button class="turtle-player">Tortuga</button><button class="coin-rain" data-collect-online="1">Moneda</button><button class="turtle-player blue">Tortuga</button></div><button class="big-action" data-collect-online="1">Recoger moneda</button></div>';
}
function bindGamesCarousel(root) {
  const shell = $('.games-carousel', root);
  if (!shell || shell.dataset.bound === 'yes') return;
  shell.dataset.bound = 'yes';
  let down = false, sx = 0, sy = 0;
  shell.addEventListener('pointerdown', e => { down = true; sx = e.clientX; sy = e.clientY; });
  shell.addEventListener('pointerup', e => {
    if (!down) return;
    down = false;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      const current = +store.get('gamesPage', 0);
      const next = dx < 0 ? 1 : 0;
      if (next !== current) { store.set('gamesPage', next); renderOpenApp(); }
    }
  });
  shell.addEventListener('pointercancel', () => { down = false; });
}

function setGameStatus(root, text) {
  const el = $('#gameStatus', root);
  if (el) el.textContent = text;
}

function handleMemory(card, root) {
  if (gameRuntime.memoryLock || card.classList.contains('matched') || card.classList.contains('open')) return;
  card.textContent = card.dataset.memoryValue;
  card.classList.add('open');
  if (!gameRuntime.memoryFirst) {
    gameRuntime.memoryFirst = card;
    return;
  }
  const first = gameRuntime.memoryFirst;
  gameRuntime.memoryFirst = null;
  if (first.dataset.memoryValue === card.dataset.memoryValue) {
    first.classList.add('matched');
    card.classList.add('matched');
    gameRuntime.memoryScore += 10;
    sound(760, .07, 'triangle');
    setGameStatus(root, `Muy bien. Puntos: ${gameRuntime.memoryScore}`);
    if ($$('.memory-card', root).every(c => c.classList.contains('matched'))) {
      saveGameScore('memory', gameRuntime.memoryScore);
      setGameStatus(root, `Ganaste. Record: ${scoreFor('memory')}`);
    }
  } else {
    gameRuntime.memoryLock = true;
    setTimeout(() => {
      first.textContent = '?';
      card.textContent = '?';
      first.classList.remove('open');
      card.classList.remove('open');
      gameRuntime.memoryLock = false;
    }, 700);
  }
}

function handleTtt(tile, root) {
  const i = +tile.dataset.ttt;
  if (gameRuntime.tttOver || gameRuntime.tttBoard[i]) return;
  gameRuntime.tttBoard[i] = 'X';
  tile.textContent = 'X';
  if (checkTtt('X')) {
    saveGameScore('ttt', scoreFor('ttt') + 1);
    gameRuntime.tttOver = true;
    setGameStatus(root, 'Ganaste. Nueva ronda?');
    return;
  }
  const empty = gameRuntime.tttBoard.map((v,idx)=>v ? null : idx).filter(v => v !== null);
  if (!empty.length) { gameRuntime.tttOver = true; return setGameStatus(root, 'Empate. Nueva ronda?'); }
  const bot = smartTttMove(empty);
  gameRuntime.tttBoard[bot] = 'O';
  $(`[data-ttt="${bot}"]`, root).textContent = 'O';
  if (checkTtt('O')) { gameRuntime.tttOver = true; setGameStatus(root, 'Luna gano esta vez.'); } else setGameStatus(root, 'Tu turno: X');
}

function smartTttMove(empty) {
  const board = gameRuntime.tttBoard;
  const winLines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
  const findMove = mark => {
    for (const line of winLines) {
      const marks = line.map(i => board[i]);
      if (marks.filter(v => v === mark).length === 2 && marks.includes('')) return line[marks.indexOf('')];
    }
    return null;
  };
  return findMove('O') ?? findMove('X') ?? (board[4] ? null : 4) ?? [0,2,6,8].find(i => !board[i]) ?? empty[Math.floor(Math.random() * empty.length)];
}

function checkTtt(mark) {
  return [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]].some(line => line.every(i => gameRuntime.tttBoard[i] === mark));
}

function moveFly(root) {
  const fly = $('#flyBug', root);
  const area = $('#flyPlay', root);
  if (!fly || !area) return;
  const maxX = Math.max(10, area.clientWidth - fly.offsetWidth - 20);
  const maxY = Math.max(10, area.clientHeight - fly.offsetHeight - 20);
  fly.style.left = `${10 + Math.random() * maxX}px`;
  fly.style.top = `${10 + Math.random() * maxY}px`;
}

function startFly(root) {
  clearInterval(gameRuntime.flyTimer);
  gameRuntime.flyScore = 0;
  moveFly(root);
  setGameStatus(root, 'Puntos: 0');
  const endAt = Date.now() + 20000;
  gameRuntime.flyTimer = setInterval(() => {
    moveFly(root);
    if (Date.now() > endAt) {
      clearInterval(gameRuntime.flyTimer);
      saveGameScore('fly', gameRuntime.flyScore);
      setGameStatus(root, `Termino. Puntos: ${gameRuntime.flyScore}`);
    }
  }, 900);
}

function hitFly(root) {
  gameRuntime.flyScore += 1;
  sound(740, .05);
  setGameStatus(root, `Puntos: ${gameRuntime.flyScore}`);
  moveFly(root);
}

function startReflex(root) {
  clearTimeout(gameRuntime.reflexTimer);
  const pad = $('#reflexPad', root);
  pad.className = 'reflex-pad waiting';
  pad.textContent = 'Espera...';
  setGameStatus(root, 'No toques todavía.');
  gameRuntime.reflexTimer = setTimeout(() => {
    gameRuntime.reflexStart = performance.now();
    pad.className = 'reflex-pad ready';
    pad.textContent = 'TOCA';
    setGameStatus(root, 'Ahora.');
  }, 900 + Math.random() * 2200);
}

function hitReflex(root) {
  const pad = $('#reflexPad', root);
  if (!pad.classList.contains('ready')) return setGameStatus(root, 'Muy pronto. Espera el verde.');
  const ms = Math.round(performance.now() - gameRuntime.reflexStart);
  const best = scoreFor('reflex');
  if (!best || ms < best) saveGameScore('reflex', ms);
  pad.className = 'reflex-pad';
  pad.textContent = `${ms} ms`;
  setGameStatus(root, `Tiempo: ${ms} ms. Mejor: ${scoreFor('reflex')} ms`);
}

function startSimon(root) {
  gameRuntime.simon.push(['green','blue','yellow','pink'][Math.floor(Math.random() * 4)]);
  gameRuntime.simonInput = [];
  setGameStatus(root, `Nivel ${gameRuntime.simon.length}`);
  playSimon(root);
}

function playSimon(root) {
  gameRuntime.simon.forEach((color, i) => setTimeout(() => {
    const pad = $(`[data-simon="${color}"]`, root);
    pad.classList.add('flash');
    sound({ green: 330, blue: 392, yellow: 440, pink: 523 }[color], .14);
    setTimeout(() => pad.classList.remove('flash'), 280);
  }, 450 * i));
}

function hitSimon(color, root) {
  gameRuntime.simonInput.push(color);
  const i = gameRuntime.simonInput.length - 1;
  sound({ green: 330, blue: 392, yellow: 440, pink: 523 }[color], .1);
  if (gameRuntime.simonInput[i] !== gameRuntime.simon[i]) {
    saveGameScore('simon', Math.max(scoreFor('simon'), gameRuntime.simon.length - 1));
    gameRuntime.simon = [];
    gameRuntime.simonInput = [];
    setGameStatus(root, 'Ups. Toca Empezar para intentar otra vez.');
    return;
  }
  if (gameRuntime.simonInput.length === gameRuntime.simon.length) {
    saveGameScore('simon', gameRuntime.simon.length);
    setGameStatus(root, 'Bien. Siguiente nivel...');
    setTimeout(() => startSimon(root), 850);
  }
}

function bindSettings(root) {
  $('#darkMode', root).onchange = e => { state.settings.dark = e.target.checked; saveSettings(); };
  $('#setVolume', root).oninput = e => { state.settings.volume = +e.target.value; saveSettings(); };
  $('#setBright', root).oninput = e => { state.settings.brightness = +e.target.value; saveSettings(); };
  $('#setIconSize', root).oninput = e => { state.settings.iconSize = +e.target.value; saveSettings(); renderDesktop(); };
  $('#setPresentation', root).onchange = e => { state.settings.presentation = e.target.value; saveSettings(); renderDesktop(); };
  $('#setAnimations', root).onchange = e => { state.settings.animations = e.target.checked; saveSettings(); };
  $('#setBg', root).onchange = e => { state.settings.background = e.target.value; saveSettings(); renderDesktop(); };
  $('#setCallTone', root).onchange = e => { state.settings.callTone = e.target.value; saveSettings(); playCallTone(e.target.value); setTimeout(stopCallTone, 2200); };
  $('#setNotifyTone', root).onchange = e => { state.settings.notifyTone = e.target.value; saveSettings(); playNotifyTone(e.target.value); };
  $('#testSound', root).onclick = () => { playNotifyTone(); setTimeout(()=>{ playCallTone(); setTimeout(stopCallTone, 1800); }, 650); toast('Sonidos listos.'); };
  $('#resetSettings', root).onclick = () => { state.settings = { dark:false, volume:.75, brightness:1, animations:true, iconSize:92, lang:'es', background:'pond', presentation:'classic', callTone:'frogloop', notifyTone:'frog2' }; saveSettings(); renderDesktop(); renderOpenApp(); };
  $('#unlockParentLink', root).onclick = async () => {
    const password = $('#parentControlPassword', root)?.value || '';
    try {
      await api('/api/parent/verify-password', { method:'POST', body: JSON.stringify({ password }) });
      $('#parentPasswordGate', root)?.classList.add('hidden');
      $('#parentCodeZone', root)?.classList.remove('hidden');
      toast('Zona de vinculación abierta.');
    } catch (err) { toast(err.message || 'Contraseña incorrecta.'); }
  };
  $('#linkParentControl', root).onclick = async () => {
    const code = ($('#parentLinkCode', root)?.value || '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) return toast('Escribe el código de 6 dígitos.');
    try {
      const control = await api('/api/parent/link', { method:'POST', body: JSON.stringify({ code, wifi: navigator.onLine ? 'Wi-Fi familiar' : '', deviceName: 'Lilypad' }) });
      state.parentControl = control;
      toast('Control parental vinculado.');
      renderDesktop();
      renderOpenApp();
    } catch (err) { toast(err.message || 'Código inválido.'); }
  };
  $('#askPerms', root).onclick = () => navigator.mediaDevices.getUserMedia({ audio:true, video:true }).then(s => { s.getTracks().forEach(t=>t.stop()); toast('Permisos disponibles.'); lily.ensureWakeWordSoon(); }).catch(()=>toast('Permisos no concedidos.'));
  $('#logoutBtn', root).onclick = () => { localStorage.removeItem('lily:me'); localStorage.removeItem('lily:token'); state.me = null; state.token = null; bootstrap(); };
}

function applySettings() {
  document.body.classList.toggle('dark', !!state.settings.dark);
  document.body.dataset.bg = state.settings.background || 'pond';
  document.body.dataset.presentation = state.settings.presentation || 'classic';
  document.documentElement.style.setProperty('--icon-size', `${state.settings.iconSize || 92}px`);
  document.documentElement.style.setProperty('--ui-brightness', state.settings.brightness || 1);
  document.documentElement.style.setProperty('--anim', state.settings.animations ? 'running' : 'paused');
  const os = $('#os');
  if (os) os.style.filter = `brightness(${state.settings.brightness || 1})`;
  if (state.ambient?.gain) state.ambient.gain.gain.setTargetAtTime(Math.max(0.0001, state.settings.volume || .75), state.ambient.ctx.currentTime, 0.08);
}

const lily = {
  recognition: null,
  active: false,
  wakeStarted: false,
  showChoices(message = '') {
    const box = $('#lilyText');
    if (!box) return;
    box.innerHTML = '<span id="lilyDebug" class="lily-debug"></span>';
    box.onclick = null;
    box.onpointerdown = null;
    box.onkeydown = null;
  },
  ensureWakeWordSoon() { if (this.wakeStarted || this.active) return; setTimeout(() => this.initWakeWord(), 350); },
  initWakeWord() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || this.active || this.wakeStarted) return;
    this.wakeStarted = true;
    this.recognition = new SR();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = navigator.language?.startsWith('en') ? 'en-US' : 'es-ES';
    this.recognition.onresult = e => {
      const text = [...e.results].map(r => r[0].transcript).join(' ').toLowerCase();
      if (!this.active && /(hey|oye|hola)?\s*(lily|lili)/i.test(text)) this.activate(false);
    };
    this.recognition.onerror = () => { this.wakeStarted = false; };
    this.recognition.onend = () => { this.wakeStarted = false; if (!this.active) setTimeout(() => this.initWakeWord(), 900); };
    try { this.recognition.start(); } catch { this.wakeStarted = false; }
  },
  async activate(fromTap = false) {
    this.active = true;
    this.wakeStarted = false;
    try { this.recognition?.abort?.(); } catch {}
    try { this.recognition?.stop?.(); } catch {}
    speechSynthesis?.cancel?.();
    $('#desktop').classList.add('hidden');
    $('#windowLayer').classList.add('hidden');
    $('#assistant').classList.remove('hidden');
    $('#lilyCore').classList.add('thinking');
    $('#lilyHint').textContent = '';
    this.showChoices('');
    sound(740, .08, 'triangle');
    this.listenOnce();
  },
  listenOnce(fromButton = false) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return this.showChoices('Este navegador no tiene reconocimiento de voz. Usa Chrome actualizado.');
    speechSynthesis?.cancel?.();
    try { this.listenRec?.abort?.(); } catch {}
    let heard = false;
    let ended = false;
    const rec = new SR();
    this.listenRec = rec;
    rec.lang = 'es-419';
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    const debug = text => { const el = $('#lilyDebug'); if (el) el.textContent = text; };
    const finishNoResult = reason => {
      if (!this.active || heard) return;
      debug(reason);
      this.showChoices(reason + '. Toca Mantener para hablar y di una orden completa.');
    };
    const timer = setTimeout(() => finishNoResult('Sin resultado del microfono'), 9000);
    rec.onaudiostart = () => debug('Microfono abierto');
    rec.onspeechstart = () => debug('Voz detectada');
    rec.onspeechend = () => debug('Procesando voz');
    rec.onstart = () => {
      sound(880, .06, 'triangle');
      $('#lilyHint').textContent = 'Escucho';
      this.showChoices('Te escucho... habla ahora.');
      debug('Microfono iniciado');
    };
    rec.onresult = e => {
      const result = e.results?.[0];
      const transcript = result?.[0]?.transcript?.trim() || '';
      debug(transcript ? 'Escuche: ' + transcript : 'Resultado vacio');
      if (transcript) {
        heard = true;
        ended = true;
        clearTimeout(timer);
        try { rec.stop(); } catch {}
        this.handle(transcript);
      }
    };
    rec.onerror = event => {
      ended = true;
      clearTimeout(timer);
      const code = event?.error || 'error';
      const msg = code === 'not-allowed' ? 'Permiso de microfono bloqueado' : code === 'no-speech' ? 'No detecte voz' : code === 'network' ? 'La voz de Chrome no esta disponible por red' : 'Error de microfono: ' + code;
      debug(msg);
      this.showChoices(msg + '. Puedes escribir la orden abajo.');
    };
    rec.onend = () => {
      clearTimeout(timer);
      if (!heard && !ended && this.active) finishNoResult('Termino sin texto');
    };
    try { rec.start(); }
    catch (err) {
      clearTimeout(timer);
      debug('No inicio: ' + (err?.message || 'microfono ocupado'));
      this.showChoices('No pude iniciar el microfono. Toca Mantener para hablar otra vez.');
    }
  },
  async visualizeMic() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new (window.AudioContext || window.webkitAudioContext)(), analyser = ctx.createAnalyser(), data = new Uint8Array(analyser.frequencyBinCount);
      ctx.createMediaStreamSource(stream).connect(analyser);
      const tick = () => {
        if (!this.active) { stream.getTracks().forEach(t=>t.stop()); ctx.close(); return; }
        analyser.getByteFrequencyData(data);
        const vol = data.reduce((a,b)=>a+b,0) / data.length / 255;
        $('#lilyCore').style.transform = 'scale(' + (1 + vol * .55) + ')';
        $('#lilyCore').style.filter = 'brightness(' + (1 + vol * .65) + ')';
        requestAnimationFrame(tick);
      };
      tick();
    } catch { this.showChoices('Necesito permiso de microfono. Mientras tanto, usa los botones.'); }
  },
  async handle(text) {
    if (!text) return this.showChoices('Toca una opcion o habla otra vez.');
    $('#lilyText').textContent = text;
    $('#lilyCore').classList.add('thinking');
    const reply = await lilyBrain(text);
    speak(reply, { onend: () => setTimeout(() => this.close(), 650), animate: true, timeout: 3500 });
  },
  close() {
    speechSynthesis?.cancel?.();
    this.active = false;
    $('#assistant').classList.add('hidden');
    $('#desktop').classList.remove('hidden');
    $('#windowLayer').classList.remove('hidden');
    $('#lilyCore').style.transform = '';
    $('#lilyCore').style.filter = '';
    $('#lilyCore').classList.remove('thinking');
    $('#lilyHint').textContent = 'Hey, Lily';
  }
};

function plainCommand(value = '') {
  return String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function parseSpokenTime(text) {
  const match = plainCommand(text).match(/(?:a las|para las|alarma)\s*(\d{1,2})(?::| y | con |\s)?(\d{2})?/);
  if (!match) return null;
  const h = Math.min(23, Math.max(0, +match[1]));
  const m = Math.min(59, Math.max(0, +(match[2] || 0)));
  const at = new Date();
  at.setHours(h, m, 0, 0);
  if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
  return at;
}

async function weatherReply() {
  if (!navigator.geolocation) return 'No tengo acceso a la ubicación en este dispositivo.';
  try {
    const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 7000 }));
    const latitude = pos.coords.latitude;
    const longitude = pos.coords.longitude;
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + latitude + '&longitude=' + longitude + '&current=temperature_2m,precipitation,weather_code&timezone=auto';
    const data = await fetch(url).then(r => r.json());
    const temp = Math.round(data.current && data.current.temperature_2m);
    const rain = (data.current && data.current.precipitation) || 0;
    return Number.isFinite(temp) ? 'Ahora hay aproximadamente ' + temp + ' grados. ' + (rain > 0 ? 'Parece que está lloviendo un poquito.' : 'No veo lluvia ahora mismo.') : 'No pude leer el clima ahora.';
  } catch {
    return 'Necesito permiso de ubicación e internet para decir el clima.';
  }
}

async function lilyBrain(raw) {
  const text = plainCommand(raw);
  const appMatch = apps.find(a => text.includes(plainCommand(a[2])) || text.includes(a[0]) || (a[0] === 'pond' && text.includes('pantano')) || (a[0] === 'draw' && text.includes('dibujar')) || (a[0] === 'camera' && text.includes('camara')) || (a[0] === 'music' && text.includes('musica')) || (a[0] === 'browser' && (text.includes('navegador') || text.includes('internet'))) || (a[0] === 'settings' && text.includes('ajustes')));
  if (appMatch && (text.includes('abre') || text.includes('abrir') || text.includes('open') || text.includes('pon') || text.includes('ve a'))) { openApp(appMatch[0]); return 'Claro, abro ' + appMatch[2] + '.'; }
  if (text.includes('cierra') || text.includes('cerrar')) { closeApp(); return 'Listo, cerré la ventana suavemente.'; }
  if (text.includes('hora')) { showTimeOverlay(); return 'Son las ' + new Date().toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) + '. Toca la hora para volver al escritorio.'; }
  if (text.includes('fecha') || text.includes('dia') || text.includes('que dia')) return 'Hoy es ' + new Date().toLocaleDateString('es', { weekday:'long', day:'numeric', month:'long' }) + '.';
  if (text.includes('clima') || text.includes('tiempo')) return await weatherReply();
  if (text.includes('chiste')) {
    const jokes = ['¿Qué hace una rana en una biblioteca? Salta de cuento en cuento.', '¿Por qué el nenúfar estaba feliz? Porque todo le flotaba bien.', '¿Qué le dijo una burbuja a otra? Nos vemos arriba.'];
    return jokes[Math.floor(Math.random() * jokes.length)];
  }
  if (text.includes('trabalenguas')) return 'Tres tristes sapitos saltan sobre siete suaves nenúfares sin salpicar.';
  if (text.includes('adivinanza')) return 'Adivinanza: Vivo en el agua, soy verde y salto sin parar. ¿Quién soy? Una rana.';
  if (text.includes('alexa') || text.includes('dispositivo inteligente') || text.includes('luces inteligentes')) return 'Me encantaría ayudar con tus dispositivos. Desde una web no puedo controlar Alexa directamente sin una integración oficial, cuenta y permisos especiales. Puedo abrir una app o recordarte qué comando decirle a Alexa.';
  if (text.includes('alarma')) {
    const at = parseSpokenTime(raw);
    if (!at) { openApp('clock'); return 'Abrí Reloj. Dime algo como: pon una alarma a las siete treinta.'; }
    state.alarmAt = at.getTime(); store.set('alarmAt', state.alarmAt); updateNotch(); openApp('clock'); return 'Alarma puesta para las ' + at.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }) + '.';
  }
  if (text.includes('evento') || text.includes('calendario')) {
    const title = raw.replace(/crea|crear|agrega|agenda|evento|calendario|lily/gi, '').trim() || 'Evento de Lily';
    state.events.unshift({ id:'event_' + Date.now(), title, date:new Date().toISOString().slice(0,10), time:'', updatedAt:Date.now() }); store.set('events', state.events); openApp('calendar'); return 'Creé el evento: ' + title + '. Puedes editar la fecha en Calendario.';
  }
  if (text.includes('nota')) {
    const note = { id:'note_' + Date.now(), title:'Nota de Lily', text:raw.replace(/crea|crear|nota|lily/gi,'').trim() || 'Recordar jugar en el pantano.', color:'#dff8e3', pinned:true, updatedAt:Date.now() };
    state.notes.unshift(note); store.set('notes', state.notes); openApp('notes'); return 'He creado una nota y la dejé fijada.';
  }
  if (text.includes('recordatorio')) {
    state.events.unshift({ id:'event_' + Date.now(), title:raw, date:new Date().toISOString().slice(0,10), time:'', updatedAt:Date.now() }); store.set('events', state.events); openApp('calendar'); return 'Recordatorio guardado en el calendario.';
  }
  if (text.includes('musica') || text.includes('música')) { openApp('music'); playAmbient('nature'); updateNotch('Música sonando', 'music'); return 'Pongo sonidos suaves de naturaleza.'; }
  const calc = text.match(/(\d+)\s*([+\-x*/])\s*(\d+)/);
  if (calc) {
    const a = +calc[1], b = +calc[3], op = calc[2];
    const val = op === '+' ? a+b : op === '-' ? a-b : op === 'x' || op === '*' ? a*b : a/b;
    return 'El resultado es ' + val + '.';
  }
  if (text.includes('mensaje')) { openApp('pond'); return 'Abrí El Pantano para leer tus mensajes.'; }
  if (text.includes('navegador') || text.includes('internet') || text.includes('busca')) { openApp('browser'); return 'Abrí el navegador web. Puedes buscar o escribir una página segura.'; }
  return 'Puedo abrir apps, decir la hora y el día, contar chistes, decir trabalenguas, poner alarmas, crear eventos, crear notas, calcular y revisar el clima con permiso de ubicación.';
}

function speak(text, options = {}) {
  if (!('speechSynthesis' in window)) return options.onend?.();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = speechSynthesis.getVoices();
  if (options.voiceIndex >= 0) u.voice = voices[options.voiceIndex];
  else u.voice = voices.find(v => v.lang?.startsWith('es')) || voices.find(v => v.lang?.startsWith('en')) || voices[0];
  u.rate = options.rate || 1.0; u.pitch = options.pitch || 1.14; u.volume = options.volume ?? state.settings.volume ?? .75;
  let ended = false;
  const finish = () => { if (ended) return; ended = true; if ($('#lilyCore')) $('#lilyCore').style.transform = ''; options.onend?.(); };
  u.onstart = () => { if (options.animate || lily.active) pulseSpeech(); };
  u.onend = finish;
  u.onerror = finish;
  setTimeout(finish, options.timeout || Math.max(2200, text.length * 85));
  try { speechSynthesis.speak(u); } catch { finish(); }
}

function pulseSpeech() {
  let t = 0;
  const tick = () => {
    if (!speechSynthesis.speaking || !lily.active) return;
    t += .18;
    $('#lilyCore').style.transform = `scale(${1.05 + Math.sin(t) * .12})`;
    requestAnimationFrame(tick);
  };
  tick();
}

function ripple(e) {
  const r = document.createElement('span');
  r.className = 'ripple';
  r.style.left = `${e.clientX}px`;
  r.style.top = `${e.clientY}px`;
  $('#rippleLayer').append(r);
  setTimeout(() => r.remove(), 750);
}

function imageFileToData(file, maxSide = 1280, quality = .82) {
  if (!file || !file.type?.startsWith('image/')) return fileToData(file);
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function fileToData(file) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(file);
  });
}

function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, s => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[s]));
}

boot();
















