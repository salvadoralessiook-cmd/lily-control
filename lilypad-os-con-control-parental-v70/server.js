const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const seed = {
  users: [],
  posts: [],
  comments: [],
  chats: [],
  messages: [],
  notifications: [],
  notes: [],
  files: [],
  drawings: [],
  events: [],
  scores: [],
  settings: {},
  parentActivity: [],
  parentProfiles: {},
  parentLinkCodes: {},
  deviceParentId: '',
  parentControl: {
    linked: false,
    linkCode: '',
    linkCodeExpiresAt: 0,
    parentPasswordHash: '',
    parentPasswordSetAt: 0,
    linkedDevice: null,
    paused: false,
    dailyLimit: 180,
    blockedApps: [],
    chatEnabled: true,
    internet: 'wifi-data',
    bedtime: { enabled: false, start: '21:00', end: '07:00' },
    studyMode: { enabled: false, apps: ['notes', 'camera', 'calendar'] },
    childProfile: { name: '', age: '', avatar: 'frog', color: '#4CAF50' },
    notifications: { lowBattery: true, blockedApp: true, timeUp: true, offline: true, inactive: true },
    theme: 'light',
    language: 'es',
    wifi: '',
    location: { city: 'Sin vincular', accuracy: 0, updatedAt: null },
    screenshot: '',
    updatedAt: Date.now()
  },
  resetTokens: {}
};

function normalizeParentControl(rawControl = {}) {
  return {
    ...seed.parentControl,
    ...(rawControl || {}),
    bedtime: { ...seed.parentControl.bedtime, ...(rawControl?.bedtime || {}) },
    studyMode: { ...seed.parentControl.studyMode, ...(rawControl?.studyMode || {}) },
    childProfile: { ...seed.parentControl.childProfile, ...(rawControl?.childProfile || {}) },
    notifications: { ...seed.parentControl.notifications, ...(rawControl?.notifications || {}) },
    location: { ...seed.parentControl.location, ...(rawControl?.location || {}) }
  };
}

function readDb() {
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2));
  const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf8').replace(/^\\uFEFF/, ''));
  const parentControl = normalizeParentControl(raw.parentControl || {});
  const parentProfiles = Object.fromEntries(Object.entries(raw.parentProfiles || {}).map(([key, value]) => [key, normalizeParentControl(value)]));
  return { ...seed, ...raw, parentControl, parentProfiles, parentLinkCodes: raw.parentLinkCodes || {}, deviceParentId: raw.deviceParentId || '' };
}

function writeDb(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function hash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const digest = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
  return `${salt}:${digest}`;
}

function verify(password, stored) {
  const [salt] = stored.split(':');
  return hash(password, salt) === stored;
}

function publicUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return safe;
}

function ensureGeneralChat(db) {
  const members = db.users.map(u => u.id);
  let chat = db.chats.find(c => c.id === 'chat_general');
  if (!chat) {
    chat = { id: 'chat_general', name: 'El Pantano', image: '', group: true, members: [], mutedBy: [], createdAt: Date.now(), general: true };
    db.chats.unshift(chat);
  }
  chat.members = Array.from(new Set([...(chat.members || []), ...members]));
  chat.general = true;
  return chat;
}


function cleanupExpiredStories(db) {
  const now = Date.now();
  db.posts = (db.posts || []).filter(p => !p.storyUntil || p.storyUntil > now);
}function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const db = readDb();
  const user = db.users.find(u => u.token === token);
  if (!user) return res.status(401).json({ error: 'Necesitas iniciar sesion.' });
  req.user = user;
  req.db = db;
  next();
}

function notify(db, userId, type, text, payload = {}) {
  if (!userId) return;
  const item = { id: id('noti'), userId, type, text, payload, read: false, createdAt: Date.now() };
  db.notifications.unshift(item);
  io.to(userId).emit('notification', item);
}

function logParentActivity(db, type, text, userId = '', level = 'info', payload = {}, parentId = '') {
  const item = { id: id('parent'), type, text, userId, level, payload, createdAt: Date.now() };
  if (parentId) {
    const control = ensureParentProfile(db, parentId);
    control.activity = control.activity || [];
    control.activity.unshift(item);
    control.activity = control.activity.slice(0, 250);
  } else {
    db.parentActivity = db.parentActivity || [];
    db.parentActivity.unshift(item);
    db.parentActivity = db.parentActivity.slice(0, 250);
  }
  io.emit('parent:activity', { parentId, item });
  return item;
}

function parentIdFrom(req) {
  const raw = req.headers['x-parent-id'] || req.query.parentId || req.body?.parentId || '';
  return String(raw || 'default-parent').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'default-parent';
}

function childParentId(db) {
  return db.deviceParentId || 'default-parent';
}

function ensureParentProfile(db, parentId = 'default-parent') {
  db.parentProfiles = db.parentProfiles || {};
  if (!db.parentProfiles[parentId]) db.parentProfiles[parentId] = normalizeParentControl({ linked: false, parentPasswordHash: '', parentPasswordSetAt: 0 });
  db.parentProfiles[parentId] = normalizeParentControl(db.parentProfiles[parentId]);
  return db.parentProfiles[parentId];
}

function saveParentProfile(db, parentId, control) {
  db.parentProfiles = db.parentProfiles || {};
  db.parentProfiles[parentId] = normalizeParentControl(control);
  if (db.deviceParentId === parentId) db.parentControl = db.parentProfiles[parentId];
  return db.parentProfiles[parentId];
}

function activeChildControl(db) {
  return db.deviceParentId ? ensureParentProfile(db, db.deviceParentId) : normalizeParentControl({ linked: false });
}

function isSuspiciousText(text = '') {
  return /(contrasena|password|hack|matar|odio|adulto|xxx|tarjeta|direccion|secreto|privado)/i.test(String(text));
}

function parentControlSummary(control) {
  const safe = { ...(control || seed.parentControl), screenshot: control?.screenshot ? 'available' : '' };
  safe.parentPasswordHash = '';
  safe.parentPasswordSet = !!control?.parentPasswordHash;
  return safe;
}
function parentSummary(db, control = db.parentControl || seed.parentControl) {
  db.parentActivity = db.parentActivity || [];
  control = normalizeParentControl(control || {});
  const parentActivity = control.activity || [];
  const now = Date.now();
  const today = new Date(); today.setHours(0,0,0,0);
  const todayMs = today.getTime();

  if (!control.linked) {
    return {
      generatedAt: now,
      devices: [],
      selected: null,
      summary: { useMinutes: 0, limitMinutes: control.dailyLimit || 0, appsUsed: 0, chatMessages: 0, unlocks: 0 },
      activity: parentActivity.slice(0, 80),
      latest: parentActivity[0] || null,
      topApps: [],
      allowedApps: 0,
      appLimit: 0,
      chatEnabled: !!control.chatEnabled,
      webMode: control.internet || 'wifi-data',
      bedtime: `${control.bedtime?.start || '21:00'} - ${control.bedtime?.end || '07:00'}`,
      control: parentControlSummary(control)
    };
  }

  const sourceDevices = control.linkedDevice ? [{ id: control.linkedDevice.id || 'local-lilypad', name: control.childProfile?.name || control.linkedDevice.name || 'Lilypad', username: 'lilypad', status: 'online', createdAt: control.linkedDevice.linkedAt || now, updatedAt: control.linkedDevice.lastSync || now, followers: [], following: [] }] : [];
  const users = sourceDevices.map(u => {
    const userMessages = (db.messages || []).filter(m => m.userId === u.id && m.createdAt >= todayMs && !m.deleted);
    const telemetry = db.parentTelemetry?.[u.id] || {};
    const useMinutes = Number(telemetry.useMinutes || 0);
    const battery = Number(telemetry.battery || 0);
    return {
      ...publicUser(u),
      battery,
      wifi: control.wifi || 'Wi-Fi familiar',
      useMinutes,
      limitMinutes: control.dailyLimit || 180,
      appsUsed: Number(telemetry.appsUsed || 0),
      lastConnection: u.status === 'online' ? now : (u.updatedAt || u.createdAt || now - 600000)
    };
  });

  const derived = [];
  (db.messages || []).filter(m => !m.deleted && m.createdAt >= todayMs && isSuspiciousText(m.text)).slice(-20).forEach(m => {
    derived.push({ id: 'derived_' + m.id, type:'suspicious-message', text:'Mensaje sospechoso: ' + String(m.text || '').slice(0, 80), userId:m.userId, level:'danger', createdAt:m.createdAt });
  });
  const activity = [...parentActivity, ...derived].sort((a,b) => b.createdAt - a.createdAt).slice(0, 80);
  const topApps = Object.entries(db.parentAppUsage || {}).map(([name, info]) => ({
    name,
    minutes: Number(info.minutes || 0),
    icon: info.icon || '*'
  })).filter(app => app.minutes > 0).sort((a,b) => b.minutes - a.minutes);
  const appLimit = 12;
  const blocked = new Set(control.blockedApps || []);
  const allowedApps = Math.max(0, appLimit - blocked.size - (control.chatEnabled ? 0 : 1));
  return {
    generatedAt: now,
    devices: users,
    selected: users[0] || null,
    summary: {
      useMinutes: users.reduce((n,u)=>n + (u.useMinutes || 0), 0),
      limitMinutes: Math.max(control.dailyLimit || 180, users.length * (control.dailyLimit || 180)),
      appsUsed: users.reduce((n,u)=>n + (u.appsUsed || 0), 0),
      chatMessages: (db.messages || []).filter(m => m.createdAt >= todayMs && !m.deleted).length,
      unlocks: activity.filter(a => a.type === 'blocked-app' || a.type === 'suspicious-message').length
    },
    activity,
    latest: activity[0] || null,
    topApps,
    allowedApps,
    appLimit,
    chatEnabled: !!control.chatEnabled,
    webMode: control.internet === 'blocked' ? 'Internet bloqueado' : control.internet === 'wifi' ? 'Solo Wi-Fi' : 'Wi-Fi y datos',
    bedtime: `${control.bedtime?.start || '21:00'} - ${control.bedtime?.end || '07:00'}`,
    control: parentControlSummary(control)
  };
}
function emitParentUpdate(db, parentId = '') {
  try { io.emit('parent:update', { parentId, generatedAt: Date.now() }); } catch {}
  if (!parentId || db.deviceParentId === parentId) {
    try { io.emit('parent:control', activeChildControl(db)); } catch {}
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, UPLOAD_DIR),
    filename: (_, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname || '.png')}`)
  }),
  limits: { fileSize: 8 * 1024 * 1024 }
});

app.use(express.json({ limit: '35mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOAD_DIR));

function escapeBrowserAttr(value) {
  return String(value || '').replace(/[&<>"]/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[ch]));
}

app.get('/api/browser', async (req, res) => {
  try {
    const raw = String(req.query.url || '');
    const target = new URL(raw);
    if (!['http:', 'https:'].includes(target.protocol)) return res.status(400).send('URL no permitida');
    const upstream = await fetch(target.toString(), {
      headers: {
        'user-agent': 'Mozilla/5.0 (Lilypad Ribbit Browser) AppleWebKit/537.36 Chrome Safari',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
      }
    });
    const type = upstream.headers.get('content-type') || 'text/html; charset=utf-8';
    res.setHeader('x-frame-options', 'ALLOWALL');
    res.setHeader('content-security-policy', "frame-ancestors *");
    if (type.includes('text/html')) {
      let html = await upstream.text();
      const base = '<base href="' + escapeBrowserAttr(target.toString()) + '">';
      const style = '<style>html,body{max-width:100%;overflow-wrap:anywhere}img,video{max-width:100%;height:auto}a{color:#075f42}</style>';
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head([^>]*)>/i, '<head$1>' + base + style);
      else html = base + style + html;
      html = html.replace(/integrity=("[^"]*"|'[^']*')/gi, '');
      return res.type('html').send(html);
    }
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('content-type', type);
    return res.send(buffer);
  } catch (err) {
    return res.status(502).type('html').send('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:system-ui;background:#eaffff;color:#073f31;padding:24px"><h2>Ribbit no pudo abrir esta pagina.</h2><p>Algunas paginas bloquean navegadores dentro de apps. Usa el boton Abrir afuera.</p></body>');
  }
});

app.post('/api/auth/register', (req, res) => {
  const { username, email, password, name, avatar, photo } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Usuario y contrasena son obligatorios.' });
  const db = readDb();
  if (db.users.some(u => u.username.toLowerCase() === username.toLowerCase() || (email && u.email === email))) {
    return res.status(409).json({ error: 'Ese usuario o correo ya existe.' });
  }
  const user = {
    id: id('user'),
    username,
    email: email || '',
    passwordHash: hash(password),
    token: id('token'),
    name: name || username,
    bio: 'Explorando el pantano.',
    avatar: avatar || 'frog',
    photo: photo || '',
    followers: [],
    following: [],
    friends: [],
    friendRequests: [],
    blocked: [],
    muted: [],
    status: 'online',
    createdAt: Date.now()
  };
  db.users.push(user);
  ensureGeneralChat(db);
  writeDb(db);
  res.json({ user: publicUser(user), token: user.token });
});

app.post('/api/auth/login', (req, res) => {
  const { login, password } = req.body;
  const db = readDb();
  const user = db.users.find(u => u.username.toLowerCase() === String(login || '').toLowerCase() || u.email === login);
  if (!user || !verify(password || '', user.passwordHash)) return res.status(401).json({ error: 'Credenciales incorrectas.' });
  user.token = id('token');
  user.status = 'online';
  ensureGeneralChat(db);
  writeDb(db);
  res.json({ user: publicUser(user), token: user.token });
});

app.post('/api/auth/recover', (req, res) => {
  const db = readDb();
  const user = db.users.find(u => u.email === req.body.email || u.username === req.body.login);
  if (user) db.resetTokens[user.id] = id('reset');
  writeDb(db);
  res.json({ message: 'Si la cuenta existe, Lily preparo un enlace de recuperacion simulado.' });
});

app.get('/api/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));
app.patch('/api/me', auth, (req, res) => {
  const user = req.db.users.find(u => u.id === req.user.id);
  ['name', 'username', 'bio', 'avatar', 'photo', 'status'].forEach(k => {
    if (req.body[k] !== undefined) user[k] = req.body[k];
  });
  writeDb(req.db);
  io.emit('users:update', req.db.users.map(publicUser));
  res.json({ user: publicUser(user) });
});

app.post('/api/friends/request/:userId', auth, (req, res) => {
  const me = req.db.users.find(u => u.id === req.user.id);
  const target = req.db.users.find(u => u.id === req.params.userId);
  if (!target || target.id === me.id) return res.status(404).json({ error: 'Usuario no disponible.' });
  me.friends = me.friends || []; target.friends = target.friends || []; target.friendRequests = target.friendRequests || [];
  if (me.friends.includes(target.id)) return res.json({ me: publicUser(me), target: publicUser(target), already:true });
  if (!target.friendRequests.includes(me.id)) target.friendRequests.push(me.id);
  notify(req.db, target.id, 'friend-request', `${me.name} quiere agregarte como amigo.`, { userId: me.id });
  writeDb(req.db);
  io.emit('users:update', req.db.users.map(publicUser));
  res.json({ me: publicUser(me), target: publicUser(target) });
});

app.post('/api/friends/accept/:userId', auth, (req, res) => {
  const me = req.db.users.find(u => u.id === req.user.id);
  const other = req.db.users.find(u => u.id === req.params.userId);
  if (!other || other.id === me.id) return res.status(404).json({ error: 'Usuario no disponible.' });
  me.friends = me.friends || []; other.friends = other.friends || []; me.friendRequests = me.friendRequests || [];
  me.friendRequests = me.friendRequests.filter(id => id !== other.id);
  if (!me.friends.includes(other.id)) me.friends.push(other.id);
  if (!other.friends.includes(me.id)) other.friends.push(me.id);
  notify(req.db, other.id, 'friend-accept', `${me.name} acepto tu solicitud de amistad.`, { userId: me.id });
  writeDb(req.db);
  io.emit('users:update', req.db.users.map(publicUser));
  res.json({ me: publicUser(me), other: publicUser(other) });
});

app.post('/api/game/invite', auth, (req, res) => {
  const me = req.db.users.find(u => u.id === req.user.id);
  const target = req.db.users.find(u => u.id === req.body.toUserId);
  if (!target || target.id === me.id) return res.status(404).json({ error: 'Amigo no disponible.' });
  me.friends = me.friends || [];
  if (!me.friends.includes(target.id)) return res.status(403).json({ error: 'Solo puedes invitar amigos.' });
  ensureGeneralChat(req.db);
  const members = [me.id, target.id].sort();
  let chat = req.db.chats.find(c => !c.group && !c.general && c.members.length === 2 && members.every(id => c.members.includes(id)));
  if (!chat) {
    chat = { id: id('chat'), name: target.name, image: '', group:false, ownerId: me.id, members, mutedBy: [], createdAt: Date.now() };
    req.db.chats.unshift(chat);
  }
  const gameNames = { turtlecoins:'Tortuguitas monedas', pondrace:'Carrera de nenufares', bugdash:'Bichitos brillantes' };
  const text = `${me.name} te ha invitado a jugar ${gameNames[req.body.game] || 'Zona de Juegos'}.`;
  const msg = { id: id('msg'), chatId: chat.id, userId: me.id, text, image:'', drawing:'', postId:'', gameInvite: { game:req.body.game, from:me.id, to:target.id }, readBy:[me.id], deleted:false, createdAt: Date.now() };
  req.db.messages.push(msg);
  notify(req.db, target.id, 'game-invite', `${me.name} te ha invitado a jugar`, { chatId: chat.id, game:req.body.game });
  writeDb(req.db);
  [me.id, target.id].forEach(uid => io.to(uid).emit('chat:new', chat));
  io.to(target.id).emit('game:invite', { id: msg.id, text: `${me.name} te ha invitado a jugar`, chatId: chat.id, game:req.body.game });
  [me.id, target.id].forEach(uid => io.to(uid).emit('message:new', msg));
  res.json({ chat, message: msg });
});

app.post('/api/upload', auth, upload.single('file'), (req, res) => {
  const file = { id: id('file'), userId: req.user.id, name: req.file.originalname, url: `/uploads/${req.file.filename}`, type: req.file.mimetype, createdAt: Date.now() };
  req.db.files.unshift(file);
  writeDb(req.db);
  res.json(file);
});

app.get('/api/parent/summary', (req, res) => {
  const db = readDb();
  const parentId = parentIdFrom(req);
  cleanupExpiredStories(db);
  ensureGeneralChat(db);
  const control = ensureParentProfile(db, parentId);
  writeDb(db);
  res.json(parentSummary(db, control));
});

app.post('/api/parent/password', (req, res) => {
  const db = readDb();
  const parentId = parentIdFrom(req);
  const password = String(req.body?.password || '');
  if (password.length < 4) return res.status(400).json({ error: 'La contrasena debe tener al menos 4 caracteres.' });
  const current = ensureParentProfile(db, parentId);
  if (current.parentPasswordHash && !verify(String(req.body?.current || ''), current.parentPasswordHash)) return res.status(403).json({ error: 'Contrasena actual incorrecta.' });
  const next = saveParentProfile(db, parentId, mergeParentControl(current, { parentPasswordHash: hash(password), parentPasswordSetAt: Date.now() }));
  writeDb(db);
  emitParentUpdate(db, parentId);
  res.json(parentControlSummary(next));
});

app.post('/api/parent/verify-password', (req, res) => {
  const db = readDb();
  const parentId = parentIdFrom(req);
  const stored = ensureParentProfile(db, parentId).parentPasswordHash || '';
  if (!stored) return res.status(400).json({ error: 'Primero crea una contrasena en Lily Control.' });
  if (!verify(String(req.body?.password || ''), stored)) return res.status(403).json({ error: 'Contrasena incorrecta.' });
  res.json({ ok: true });
});
app.get('/api/parent/control', (req, res) => {
  const db = readDb();
  res.json(ensureParentProfile(db, parentIdFrom(req)));
});

function mergeParentControl(current, patch) {
  const next = { ...current, ...(patch || {}), updatedAt: Date.now() };
  if (patch?.bedtime) next.bedtime = { ...current.bedtime, ...patch.bedtime };
  if (patch?.studyMode) next.studyMode = { ...current.studyMode, ...patch.studyMode };
  if (patch?.childProfile) next.childProfile = { ...current.childProfile, ...patch.childProfile };
  if (patch?.notifications) next.notifications = { ...current.notifications, ...patch.notifications };
  if (patch?.location) next.location = { ...current.location, ...patch.location };
  if (patch?.blockedApps) next.blockedApps = Array.from(new Set(patch.blockedApps));
  return next;
}

app.patch('/api/parent/control', (req, res) => {
  const db = readDb();
  const parentId = parentIdFrom(req);
  const current = ensureParentProfile(db, parentId);
  const next = saveParentProfile(db, parentId, mergeParentControl(current, req.body || {}));
  logParentActivity(db, 'control-change', 'Lily Control actualizo la configuracion.', '', 'info', req.body || {}, parentId);
  writeDb(db);
  emitParentUpdate(db, parentId);
  res.json(next);
});

app.post('/api/parent/link-code', (req, res) => {
  const db = readDb();
  const parentId = parentIdFrom(req);
  const control = ensureParentProfile(db, parentId);
  const stored = control.parentPasswordHash || '';
  if (stored && !verify(String(req.body?.password || ''), stored)) return res.status(403).json({ error: 'Contrasena parental incorrecta.' });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  db.parentLinkCodes = db.parentLinkCodes || {};
  db.parentLinkCodes[code] = { parentId, expiresAt: Date.now() + 10 * 60 * 1000 };
  const next = saveParentProfile(db, parentId, mergeParentControl(control, { parentId, linkCode: code, linkCodeExpiresAt: db.parentLinkCodes[code].expiresAt }));
  logParentActivity(db, 'link-code', 'Codigo de vinculacion generado.', '', 'info', {}, parentId);
  writeDb(db);
  emitParentUpdate(db, parentId);
  res.json({ code, expiresAt: next.linkCodeExpiresAt });
});

app.post('/api/parent/link', (req, res) => {
  const db = readDb();
  const code = String(req.body?.code || '').trim();
  const link = db.parentLinkCodes?.[code];
  if (!code || !link || Date.now() > (link.expiresAt || 0)) return res.status(400).json({ error: 'Codigo invalido o vencido.' });
  const parentId = link.parentId;
  const control = ensureParentProfile(db, parentId);
  const next = saveParentProfile(db, parentId, mergeParentControl(control, { parentId, linked: true, linkCode: '', linkCodeExpiresAt: 0, wifi: req.body?.wifi || control.wifi || '', linkedDevice: { id: req.body?.deviceId || 'local-lilypad', name: req.body?.deviceName || 'Lilypad', linkedAt: Date.now(), lastSync: Date.now() } }));
  db.deviceParentId = parentId;
  db.parentControl = next;
  delete db.parentLinkCodes[code];
  logParentActivity(db, 'linked', 'Una Lilypad fue vinculada con Lily Control.', '', 'info', {}, parentId);
  writeDb(db);
  emitParentUpdate(db, parentId);
  res.json(next);
});

app.get('/api/parent/screenshot', (req, res) => {
  const db = readDb();
  res.json({ image: ensureParentProfile(db, parentIdFrom(req))?.screenshot || '' });
});

app.post('/api/parent/request-screenshot', (req, res) => {
  io.emit('parent:screenshot-request', { parentId: parentIdFrom(req) });
  res.json({ ok: true });
});
app.post('/api/parent/activity', (req, res) => {
  const db = readDb();
  const body = req.body || {};
  const parentId = db.deviceParentId || parentIdFrom(req);
  const item = logParentActivity(db, body.type || 'manual', body.text || 'Actividad registrada', body.userId || '', body.level || 'info', body.payload || {}, parentId);
  writeDb(db);
  emitParentUpdate(db, parentId);
  res.json(item);
});
app.get('/api/bootstrap', (req, res) => {
  const db = readDb();
  cleanupExpiredStories(db);
  ensureGeneralChat(db);
  writeDb(db);
  res.json({
    users: db.users.map(publicUser),
    posts: db.posts,
    comments: db.comments,
    chats: db.chats,
    messages: db.messages.slice(-300),
    notifications: db.notifications.slice(0, 100),
    notes: db.notes,
    files: db.files,
    drawings: db.drawings,
    events: db.events,
    scores: db.scores,
    settings: db.settings,
    parentControl: activeChildControl(db)
  });
});

app.post('/api/posts', auth, (req, res) => {
  const post = { id: id('post'), userId: req.user.id, text: req.body.text || '', image: req.body.image || '', drawing: req.body.drawing || '', likes: [], shares: 0, favoriteBy: [], createdAt: Date.now(), storyUntil: req.body.story ? Date.now() + 86400000 : null };
  req.db.posts.unshift(post);
  writeDb(req.db);
  io.emit('post:new', post);
  res.json(post);
});

app.post('/api/posts/:postId/like', auth, (req, res) => {
  const post = req.db.posts.find(p => p.id === req.params.postId);
  if (!post) return res.status(404).json({ error: 'Publicacion no encontrada.' });
  post.likes = post.likes || [];
  post.likes.includes(req.user.id) ? post.likes.splice(post.likes.indexOf(req.user.id), 1) : post.likes.push(req.user.id);
  if (post.userId !== req.user.id) notify(req.db, post.userId, 'like', `${req.user.name} dio me gusta a tu publicacion.`, { postId: post.id });
  writeDb(req.db);
  io.emit('post:update', post);
  res.json(post);
});

app.post('/api/posts/:postId/comments', auth, (req, res) => {
  const post = req.db.posts.find(p => p.id === req.params.postId);
  if (!post) return res.status(404).json({ error: 'Publicacion no encontrada.' });
  const comment = { id: id('comment'), postId: post.id, userId: req.user.id, parentId: req.body.parentId || null, text: req.body.text || '', createdAt: Date.now() };
  req.db.comments.push(comment);
  if (post.userId !== req.user.id) notify(req.db, post.userId, 'comment', `${req.user.name} comento tu publicacion.`, { postId: post.id });
  writeDb(req.db);
  io.emit('comment:new', comment);
  res.json(comment);
});

app.post('/api/follow/:userId', auth, (req, res) => {
  const target = req.db.users.find(u => u.id === req.params.userId);
  const me = req.db.users.find(u => u.id === req.user.id);
  if (!target || target.id === me.id) return res.status(404).json({ error: 'Usuario no disponible.' });
  const following = me.following.includes(target.id);
  if (following) {
    me.following = me.following.filter(x => x !== target.id);
    target.followers = target.followers.filter(x => x !== me.id);
  } else {
    me.following.push(target.id);
    target.followers.push(me.id);
    notify(req.db, target.id, 'follow', `${me.name} empezo a seguirte.`, { userId: me.id });
  }
  writeDb(req.db);
  io.emit('users:update', req.db.users.map(publicUser));
  res.json({ me: publicUser(me), target: publicUser(target) });
});

app.post('/api/chats', auth, (req, res) => {
  const members = Array.from(new Set([req.user.id, ...(req.body.members || [])])).filter(Boolean);
  if (members.length < 2) return res.status(400).json({ error: 'Elige un contacto.' });
  const group = !!req.body.group;
  ensureGeneralChat(req.db);
  if (!group && members.length === 2) {
    const existing = req.db.chats.find(c => !c.group && !c.general && c.members.length === 2 && members.every(m => c.members.includes(m)));
    if (existing) { members.forEach(m => io.to(m).emit('chat:new', existing)); return res.json(existing); }
  }
  const other = req.db.users.find(u => u.id !== req.user.id && members.includes(u.id));
  const chat = {
    id: id('chat'),
    name: req.body.name || (group ? 'Grupo del pantano' : other?.name || 'Chat privado'),
    image: req.body.image || '',
    group,
    members,
    mutedBy: [],
    ownerId: req.user.id,
    createdAt: Date.now()
  };
  req.db.chats.unshift(chat);
  writeDb(req.db);
  members.forEach(m => { io.to(m).emit('chat:new', chat); io.to(m).emit('users:update', req.db.users.map(publicUser)); });
  res.json(chat);
});
app.post('/api/chats/:chatId/messages', auth, (req, res) => {
  ensureGeneralChat(req.db);
  const chat = req.db.chats.find(c => c.id === req.params.chatId && c.members.includes(req.user.id));
  if (!chat) return res.status(404).json({ error: 'Chat no encontrado.' });
  const me = req.db.users.find(u => u.id === req.user.id);
  const blockedBySomeone = chat.members.some(memberId => {
    if (memberId === req.user.id) return false;
    const other = req.db.users.find(u => u.id === memberId);
    return (me.blocked || []).includes(memberId) || (other?.blocked || []).includes(req.user.id);
  });
  if (!chat.general && blockedBySomeone) return res.status(403).json({ error: 'No puedes enviar mensajes a este chat.' });
  const msg = { id: id('msg'), chatId: chat.id, userId: req.user.id, text: req.body.text || '', image: req.body.image || '', drawing: req.body.drawing || '', postId: req.body.postId || '', readBy: [req.user.id], deleted: false, createdAt: Date.now() };
  req.db.messages.push(msg);
  chat.members.filter(m => m !== req.user.id).forEach(m => notify(req.db, m, 'message', `${req.user.name}: ${msg.text || 'te envio algo.'}`, { chatId: chat.id }));
  writeDb(req.db);
  chat.members.forEach(m => io.to(m).emit('message:new', msg));
  res.json(msg);
});

app.post('/api/block/:userId', auth, (req, res) => {
  const target = req.db.users.find(u => u.id === req.params.userId);
  const me = req.db.users.find(u => u.id === req.user.id);
  if (!target || target.id === me.id) return res.status(404).json({ error: 'Usuario no disponible.' });
  me.blocked = me.blocked || [];
  me.following = (me.following || []).filter(x => x !== target.id);
  target.followers = (target.followers || []).filter(x => x !== me.id);
  if (me.blocked.includes(target.id)) me.blocked = me.blocked.filter(x => x !== target.id);
  else me.blocked.push(target.id);
  writeDb(req.db);
  io.to(me.id).emit('users:update', req.db.users.map(publicUser));
  res.json({ me: publicUser(me), target: publicUser(target) });
});

app.delete('/api/messages/:messageId', auth, (req, res) => {
  const msg = req.db.messages.find(m => m.id === req.params.messageId);
  if (!msg) return res.status(404).json({ error: 'Mensaje no encontrado.' });
  const chat = req.db.chats.find(c => c.id === msg.chatId && c.members.includes(req.user.id));
  if (!chat || (msg.userId !== req.user.id && chat.ownerId !== req.user.id)) return res.status(403).json({ error: 'No puedes eliminar este mensaje.' });
  msg.deleted = true;
  msg.text = '';
  msg.image = '';
  msg.drawing = '';
  msg.deletedAt = Date.now();
  writeDb(req.db);
  chat.members.forEach(m => io.to(m).emit('message:delete', { id: msg.id, chatId: msg.chatId }));
  res.json({ ok: true, message: msg });
});

app.delete('/api/chats/:chatId', auth, (req, res) => {
  const chat = req.db.chats.find(c => c.id === req.params.chatId && c.members.includes(req.user.id));
  if (!chat) return res.status(404).json({ error: 'Grupo no encontrado.' });
  if (chat.general) return res.status(403).json({ error: 'El Pantano general no se puede eliminar.' });
  if (chat.ownerId && chat.ownerId !== req.user.id) return res.status(403).json({ error: 'Solo quien creo el grupo puede eliminarlo.' });
  req.db.chats = req.db.chats.filter(c => c.id !== chat.id);
  req.db.messages = req.db.messages.filter(m => m.chatId !== chat.id);
  writeDb(req.db);
  chat.members.forEach(m => io.to(m).emit('chat:delete', { id: chat.id }));
  res.json({ ok: true });
});
app.post('/api/game/accept/:messageId', auth, (req, res) => {
  const msg = req.db.messages.find(m => m.id === req.params.messageId && m.gameInvite);
  if (!msg) return res.status(404).json({ error: 'Invitacion no encontrada.' });
  const chat = req.db.chats.find(c => c.id === msg.chatId && c.members.includes(req.user.id));
  if (!chat) return res.status(403).json({ error: 'No puedes aceptar esta invitacion.' });
  if (msg.gameInvite.to !== req.user.id) return res.status(403).json({ error: 'Esta invitacion no es para ti.' });
  msg.gameInvite.accepted = true;
  msg.gameInvite.acceptedAt = Date.now();
  const room = { id: id('room'), game: msg.gameInvite.game, chatId: chat.id, players: [msg.gameInvite.from, msg.gameInvite.to], startedAt: Date.now(), inviteId: msg.id };
  msg.gameInvite.roomId = room.id;
  req.db.gameRooms = req.db.gameRooms || [];
  req.db.gameRooms.unshift(room);
  writeDb(req.db);
  room.players.forEach(uid => {
    io.to(uid).emit('message:new', msg);
    io.to(uid).emit('game:start', room);
  });
  res.json({ ok:true, room, message: msg });
});

app.post('/api/sync/:bucket', auth, (req, res) => {
  const allowed = ['notes', 'drawings', 'events', 'scores', 'settings'];
  if (!allowed.includes(req.params.bucket)) return res.status(400).json({ error: 'Bucket invalido.' });
  const item = { ...(req.body || {}), id: req.body.id || id(req.params.bucket), userId: req.user.id, updatedAt: Date.now() };
  if (req.params.bucket === 'settings') req.db.settings[req.user.id] = item;
  else {
    const list = req.db[req.params.bucket];
    const idx = list.findIndex(x => x.id === item.id && x.userId === req.user.id);
    idx >= 0 ? list.splice(idx, 1, item) : list.unshift(item);
  }
  writeDb(req.db);
  io.to(req.user.id).emit('sync:update', { bucket: req.params.bucket, item });
  res.json(item);
});

io.on('connection', socket => {
  socket.on('auth', token => {
    const db = readDb();
    const user = db.users.find(u => u.token === token);
    if (!user) return;
    socket.userId = user.id;
    socket.join(user.id);
    user.status = 'online';
    ensureGeneralChat(db);
    writeDb(db);
    io.emit('presence:update', { userId: user.id, status: 'online' });
  });
  socket.on('parent:screenshot', data => {
    const db = readDb();
    const parentId = childParentId(db);
    const current = ensureParentProfile(db, parentId);
    saveParentProfile(db, parentId, mergeParentControl(current, { screenshot: data?.image || '' }));
    writeDb(db);
    emitParentUpdate(db, parentId);
  });
  socket.on('typing', data => {
    if (socket.userId) socket.to(data.chatId).emit('typing', { chatId: data.chatId, userId: socket.userId });
  });
  socket.on('join:chat', chatId => socket.join(chatId));
  socket.on('call:offer', data => {
    if (!socket.userId || !data?.to) return;
    io.to(data.to).emit('call:incoming', { from: socket.userId, chatId: data.chatId, offer: data.offer, renegotiate: !!data.renegotiate });
  });
  socket.on('call:answer', data => {
    if (!socket.userId || !data?.to) return;
    io.to(data.to).emit('call:answer', { from: socket.userId, answer: data.answer, renegotiate: !!data.renegotiate });
  });
  socket.on('call:ice', data => {
    if (!socket.userId || !data?.to || !data.candidate) return;
    io.to(data.to).emit('call:ice', { from: socket.userId, candidate: data.candidate });
  });
  socket.on('call:end', data => {
    if (!socket.userId || !data?.to) return;
    io.to(data.to).emit('call:end', { from: socket.userId });
  });
  socket.on('disconnect', () => {
    if (!socket.userId) return;
    const db = readDb();
    const user = db.users.find(u => u.id === socket.userId);
    if (user) {
      user.status = 'offline';
      writeDb(db);
      io.emit('presence:update', { userId: user.id, status: 'offline' });
    }
  });
});

server.listen(PORT, () => console.log(`Lilypad OS running on http://localhost:${PORT}`));






