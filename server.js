/* ============================================================
   ميدياشير — سيرفر التطبيق (server.js)
   سيرفر Node.js بدون أي مكتبات خارجية:
   - يقدّم ملفات الواجهة الثابتة (index.html / styles.css / app.js ...)
   - يوفر واجهة API كاملة للحسابات والمنشورات والتعليقات والدردشة
   - قاعدة بيانات SQLite محلية عبر وحدة node:sqlite المدمجة
   - تحديثات فورية عبر Server-Sent Events (SSE)

   التشغيل:
     node server.js
   ثم افتح: http://localhost:4321
   ============================================================ */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.join(ROOT, 'data');
const MEDIA_DIR = path.join(ROOT, 'media');
const DB_FILE = path.join(DATA_DIR, 'mediashare.db');
const ADMIN_USERNAME = String(process.env.MS_ADMIN_USERNAME || 'admin').toLowerCase();
const ADMIN_PASSWORD = String(process.env.MS_ADMIN_PASSWORD || '123456');
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30; // 30 يوماً
const MAX_BODY = 30 * 1024 * 1024;             // 30 ميجابايت للطلب
const MAX_MEDIA = 20 * 1024 * 1024;            // 20 ميجابايت للملف الواحد

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });

/* ------------------------- قاعدة البيانات ------------------------- */
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  create table if not exists users (
    id         text primary key,
    username   text unique not null,
    name       text not null,
    avatar     text,
    bio        text not null default '',
    role       text not null default 'user',
    salt       text not null,
    hash       text not null,
    created_at integer not null
  );

  create table if not exists sessions (
    token      text primary key,
    user_id    text not null references users(id) on delete cascade,
    created_at integer not null
  );

  create table if not exists posts (
    id            text primary key,
    author_id     text references users(id) on delete set null,
    author_name   text not null,
    author_avatar text,
    body          text,
    media_url     text,
    media_type    text,
    created_at    integer not null
  );

  create table if not exists likes (
    post_id    text not null references posts(id) on delete cascade,
    user_id    text not null references users(id) on delete cascade,
    created_at integer not null,
    primary key (post_id, user_id)
  );

  create table if not exists comments (
    id            text primary key,
    post_id       text not null references posts(id) on delete cascade,
    author_id     text references users(id) on delete set null,
    author_name   text not null,
    author_avatar text,
    body          text not null,
    created_at    integer not null
  );

  create table if not exists messages (
    id            text primary key,
    author_id     text references users(id) on delete set null,
    author_name   text not null,
    author_avatar text,
    body          text not null,
    created_at    integer not null
  );

  create table if not exists visits (
    id         integer primary key autoincrement,
    page       text,
    user_agent text,
    referrer   text,
    created_at integer not null
  );

  create index if not exists posts_created_idx    on posts (created_at desc);
  create index if not exists comments_post_idx    on comments (post_id, created_at);
  create index if not exists messages_created_idx on messages (created_at desc);
  create index if not exists visits_created_idx   on visits (created_at desc);
`);

function letterOf(name) {
  const n = String(name || '').trim();
  return n ? n.charAt(0).toUpperCase() : '?';
}

function newId() {
  return crypto.randomUUID();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expected) {
  try {
    const actual = crypto.scryptSync(String(password), salt, 64);
    const known = Buffer.from(String(expected), 'hex');
    return known.length === actual.length && crypto.timingSafeEqual(actual, known);
  } catch (e) {
    return false;
  }
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    avatar: row.avatar || letterOf(row.name),
    role: row.role || 'user',
    bio: row.bio || '',
    created_at: row.created_at
  };
}

/* ------------------------- البيانات الأولية ------------------------- */
let seededAdmin = false;

function seed() {
  const count = Number(db.prepare('select count(*) as c from users').get().c) || 0;
  if (count > 0) return;

  const now = Date.now();
  const { salt, hash } = hashPassword(ADMIN_PASSWORD);
  const adminId = newId();

  db.prepare(
    'insert into users (id, username, name, avatar, bio, role, salt, hash, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    adminId,
    ADMIN_USERNAME,
    'مدير المنصة',
    'م',
    'الحساب الرسمي لإدارة منصة ميدياشير.',
    'admin',
    salt,
    hash,
    now - 1000 * 60 * 60 * 24 * 30
  );

  const welcome = db.prepare(
    'insert into posts (id, author_id, author_name, author_avatar, body, created_at) values (?, ?, ?, ?, ?, ?)'
  );
  welcome.run(
    newId(), adminId, 'مدير المنصة', 'م',
    'أهلاً بك في ميدياشير.\nمساحة عربية لمشاركة الأفكار والصور والفيديو مع المجتمع. ابدأ باستكشاف المنشورات، أو أنشئ حسابك للتفاعل والتعليق.',
    now - 1000 * 60 * 18
  );
  welcome.run(
    newId(), adminId, 'مدير المنصة', 'م',
    'نصائح لمشاركة أفضل:\n• اكتب عنواناً واضحاً لفكرتك.\n• أرفق صورة أو مقطعاً قصيراً عندما يكون ذلك مفيداً.\n• حافظ على احترام الآخرين في التعليقات والدردشة.',
    now - 1000 * 60 * 60 * 5
  );

  db.prepare(
    'insert into messages (id, author_id, author_name, author_avatar, body, created_at) values (?, ?, ?, ?, ?, ?)'
  ).run(newId(), adminId, 'مدير المنصة', 'م', 'مرحباً بالجميع في الدردشة العامة.', now - 1000 * 60 * 45);

  seededAdmin = true;
}

seed();

/* ------------------------- أدوات الاستجابة ------------------------- */
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload == null ? {} : payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function fail(res, status, message) {
  sendJson(res, status, { error: message });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        reject(Object.assign(new Error('حجم الطلب أكبر من المسموح.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch (e) { reject(Object.assign(new Error('صيغة الطلب غير صحيحة.'), { status: 400 })); }
    });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}

/* ------------------------- الجلسات والمصادقة ------------------------- */
function currentUser(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const row = db.prepare(
    'select u.*, s.created_at as session_at from sessions s join users u on u.id = s.user_id where s.token = ?'
  ).get(token);
  if (!row) return null;
  if (Date.now() - Number(row.session_at) > SESSION_TTL) {
    db.prepare('delete from sessions where token = ?').run(token);
    return null;
  }
  return row;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('insert into sessions (token, user_id, created_at) values (?, ?, ?)').run(token, userId, Date.now());
  return token;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) { fail(res, 401, 'سجّل الدخول أولاً.'); return null; }
  return user;
}

function requireAdmin(req, res) {
  const user = requireUser(req, res);
  if (!user) return null;
  if (user.role !== 'admin') { fail(res, 403, 'هذا الإجراء متاح للإدارة فقط.'); return null; }
  return user;
}

/* ------------------------- الريل تايم (SSE) ------------------------- */
const sseClients = new Set();

function broadcast() {
  const payload = 'data: change\n\n';
  for (const res of sseClients) {
    try { res.write(payload); } catch (e) { sseClients.delete(res); }
  }
}

function handleEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  sseClients.add(res);
  const ping = setInterval(() => {
    try { res.write(': ping\n\n'); } catch (e) { /* ignore */ }
  }, 25000);
  req.on('close', () => {
    clearInterval(ping);
    sseClients.delete(res);
  });
}

/* ------------------------- المنشورات ------------------------- */
function mapComments(rows) {
  return rows.map((c) => ({
    id: c.id,
    author_id: c.author_id,
    author_name: c.author_name,
    author_avatar: c.author_avatar || letterOf(c.author_name),
    body: c.body,
    created_at: c.created_at
  }));
}

function listPosts() {
  const posts = db.prepare('select * from posts order by created_at desc limit 100').all();
  if (!posts.length) return [];
  const placeholders = posts.map(() => '?').join(',');
  const ids = posts.map((p) => p.id);
  const likes = db.prepare('select post_id, user_id from likes where post_id in (' + placeholders + ')').all(...ids);
  const comments = db.prepare('select * from comments where post_id in (' + placeholders + ') order by created_at asc').all(...ids);

  const likesByPost = new Map();
  likes.forEach((l) => {
    if (!likesByPost.has(l.post_id)) likesByPost.set(l.post_id, []);
    likesByPost.get(l.post_id).push(l.user_id);
  });
  const commentsByPost = new Map();
  comments.forEach((c) => {
    if (!commentsByPost.has(c.post_id)) commentsByPost.set(c.post_id, []);
    commentsByPost.get(c.post_id).push(c);
  });

  return posts.map((p) => ({
    id: p.id,
    author_id: p.author_id,
    author_name: p.author_name,
    author_avatar: p.author_avatar || letterOf(p.author_name),
    body: p.body || '',
    media_url: p.media_url,
    media_type: p.media_type,
    created_at: p.created_at,
    likes: likesByPost.get(p.id) || [],
    comments: mapComments(commentsByPost.get(p.id) || [])
  }));
}

function getPost(id) {
  return db.prepare('select * from posts where id = ?').get(id);
}

function saveMedia(dataUrl) {
  const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!match) throw Object.assign(new Error('صيغة الملف غير صحيحة.'), { status: 400 });
  const mime = match[1].toLowerCase();
  if (mime.indexOf('image/') !== 0 && mime.indexOf('video/') !== 0) {
    throw Object.assign(new Error('الملف يجب أن يكون صورة أو مقطع فيديو.'), { status: 400 });
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > MAX_MEDIA) {
    throw Object.assign(new Error('حجم الملف أكبر من 20 ميجابايت.'), { status: 413 });
  }
  const known = {
    'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
    'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov'
  };
  const ext = known[mime] || mime.split('/')[1].replace(/[^a-z0-9]/g, '') || 'bin';
  const name = newId() + '.' + ext;
  fs.writeFileSync(path.join(MEDIA_DIR, name), buffer);
  return { url: '/media/' + name, type: mime.indexOf('video/') === 0 ? 'video' : 'image' };
}

function removeMedia(mediaUrl) {
  if (!mediaUrl || mediaUrl.indexOf('/media/') !== 0) return;
  const name = path.basename(mediaUrl);
  try { fs.unlinkSync(path.join(MEDIA_DIR, name)); } catch (e) { /* ignore */ }
}

/* ------------------------- مسارات API ------------------------- */
async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, { ok: true, service: 'mediashare', mode: 'server', time: Date.now() });
    return true;
  }

  if (pathname === '/api/events' && method === 'GET') {
    handleEvents(req, res);
    return true;
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const data = await readBody(req, 1024 * 1024);
    const username = String(data.username || '').trim().toLowerCase();
    const password = String(data.password || '');
    const name = String(data.name || '').trim().slice(0, 40) || username;

    if (!/^[a-z0-9._-]{3,20}$/.test(username)) {
      fail(res, 400, 'اسم المستخدم يجب أن يكون من 3 إلى 20 حرفاً إنجليزياً أو رقماً (يُسمح بـ . _ -).');
      return true;
    }
    if (password.length < 6) {
      fail(res, 400, 'كلمة المرور يجب ألا تقل عن 6 أحرف.');
      return true;
    }
    if (db.prepare('select id from users where username = ?').get(username)) {
      fail(res, 409, 'اسم المستخدم مستخدم بالفعل، جرّب اسماً آخر.');
      return true;
    }

    const { salt, hash } = hashPassword(password);
    const id = newId();
    const isFirst = Number(db.prepare('select count(*) as c from users').get().c) === 0;
    db.prepare(
      'insert into users (id, username, name, avatar, bio, role, salt, hash, created_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, username, name, letterOf(name), '', isFirst ? 'admin' : 'user', salt, hash, Date.now());

    const token = createSession(id);
    const user = db.prepare('select * from users where id = ?').get(id);
    sendJson(res, 201, { token, user: publicUser(user) });
    broadcast();
    return true;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const data = await readBody(req, 1024 * 1024);
    const username = String(data.username || '').trim().toLowerCase();
    const password = String(data.password || '');
    const user = db.prepare('select * from users where username = ?').get(username);
    if (!user || !verifyPassword(password, user.salt, user.hash)) {
      fail(res, 401, 'اسم المستخدم أو كلمة المرور غير صحيحة.');
      return true;
    }
    const token = createSession(user.id);
    sendJson(res, 200, { token, user: publicUser(user) });
    return true;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const header = String(req.headers.authorization || '');
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (token) db.prepare('delete from sessions where token = ?').run(token);
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/me' && method === 'GET') {
    const user = requireUser(req, res);
    if (!user) return true;
    sendJson(res, 200, { user: publicUser(user) });
    return true;
  }

  if (pathname === '/api/profile' && method === 'PATCH') {
    const user = requireUser(req, res);
    if (!user) return true;
    const data = await readBody(req, 1024 * 1024);
    const name = String(data.name || '').trim().slice(0, 40) || user.name;
    const bio = String(data.bio || '').trim().slice(0, 160);
    db.prepare('update users set name = ?, bio = ?, avatar = ? where id = ?')
      .run(name, bio, letterOf(name), user.id);
    const updated = db.prepare('select * from users where id = ?').get(user.id);
    sendJson(res, 200, { user: publicUser(updated) });
    broadcast();
    return true;
  }

  if (pathname === '/api/profiles' && method === 'GET') {
    const rows = db.prepare('select * from users order by created_at asc limit 80').all();
    sendJson(res, 200, { profiles: rows.map(publicUser) });
    return true;
  }

  if (pathname === '/api/posts' && method === 'GET') {
    sendJson(res, 200, { posts: listPosts() });
    return true;
  }

  if (pathname === '/api/posts' && method === 'POST') {
    const user = requireAdmin(req, res);
    if (!user) return true;
    const data = await readBody(req, MAX_BODY);
    const body = String(data.body || '').trim().slice(0, 2000);
    const media = data.media && data.media.dataUrl ? saveMedia(data.media.dataUrl) : null;
    if (!body && !media) {
      fail(res, 400, 'اكتب نصاً أو أرفق ملفاً قبل النشر.');
      return true;
    }
    const id = newId();
    db.prepare(
      'insert into posts (id, author_id, author_name, author_avatar, body, media_url, media_type, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, user.id, user.name, user.avatar || letterOf(user.name), body, media ? media.url : null, media ? media.type : null, Date.now());
    const post = listPosts().find((p) => p.id === id);
    sendJson(res, 201, { post });
    broadcast();
    return true;
  }

  let m = pathname.match(/^\/api\/posts\/([^/]+)\/like$/);
  if (m && method === 'POST') {
    const user = requireUser(req, res);
    if (!user) return true;
    const post = getPost(m[1]);
    if (!post) { fail(res, 404, 'المنشور غير موجود.'); return true; }
    const existing = db.prepare('select 1 as ok from likes where post_id = ? and user_id = ?').get(post.id, user.id);
    if (existing) {
      db.prepare('delete from likes where post_id = ? and user_id = ?').run(post.id, user.id);
    } else {
      db.prepare('insert into likes (post_id, user_id, created_at) values (?, ?, ?)').run(post.id, user.id, Date.now());
    }
    sendJson(res, 200, { ok: true, liked: !existing });
    broadcast();
    return true;
  }

  m = pathname.match(/^\/api\/posts\/([^/]+)\/comments$/);
  if (m && method === 'POST') {
    const user = requireUser(req, res);
    if (!user) return true;
    const post = getPost(m[1]);
    if (!post) { fail(res, 404, 'المنشور غير موجود.'); return true; }
    const data = await readBody(req, 1024 * 1024);
    const body = String(data.body || '').trim().slice(0, 500);
    if (!body) { fail(res, 400, 'اكتب نص التعليق أولاً.'); return true; }
    db.prepare(
      'insert into comments (id, post_id, author_id, author_name, author_avatar, body, created_at) values (?, ?, ?, ?, ?, ?, ?)'
    ).run(newId(), post.id, user.id, user.name, user.avatar || letterOf(user.name), body, Date.now());
    sendJson(res, 201, { ok: true });
    broadcast();
    return true;
  }

  m = pathname.match(/^\/api\/comments\/([^/]+)$/);
  if (m && method === 'DELETE') {
    const user = requireUser(req, res);
    if (!user) return true;
    const comment = db.prepare('select * from comments where id = ?').get(m[1]);
    if (!comment) { fail(res, 404, 'التعليق غير موجود.'); return true; }
    if (comment.author_id !== user.id && user.role !== 'admin') {
      fail(res, 403, 'يمكنك حذف تعليقاتك فقط.');
      return true;
    }
    db.prepare('delete from comments where id = ?').run(comment.id);
    sendJson(res, 200, { ok: true });
    broadcast();
    return true;
  }

  m = pathname.match(/^\/api\/posts\/([^/]+)$/);
  if (m && method === 'DELETE') {
    const user = requireAdmin(req, res);
    if (!user) return true;
    const post = getPost(m[1]);
    if (!post) { fail(res, 404, 'المنشور غير موجود.'); return true; }
    db.prepare('delete from posts where id = ?').run(post.id);
    removeMedia(post.media_url);
    sendJson(res, 200, { ok: true });
    broadcast();
    return true;
  }

  if (pathname === '/api/messages' && method === 'GET') {
    const rows = db.prepare(
      'select * from (select * from messages order by created_at desc limit 200) order by created_at asc'
    ).all();
    sendJson(res, 200, {
      messages: rows.map((row) => ({
        id: row.id,
        author_id: row.author_id,
        author_name: row.author_name,
        author_avatar: row.author_avatar || letterOf(row.author_name),
        body: row.body,
        created_at: row.created_at
      }))
    });
    return true;
  }

  if (pathname === '/api/messages' && method === 'POST') {
    const user = requireUser(req, res);
    if (!user) return true;
    const data = await readBody(req, 1024 * 1024);
    const body = String(data.body || '').trim().slice(0, 500);
    if (!body) { fail(res, 400, 'اكتب رسالة أولاً.'); return true; }
    db.prepare(
      'insert into messages (id, author_id, author_name, author_avatar, body, created_at) values (?, ?, ?, ?, ?, ?)'
    ).run(newId(), user.id, user.name, user.avatar || letterOf(user.name), body, Date.now());
    sendJson(res, 201, { ok: true });
    broadcast();
    return true;
  }

  if (pathname === '/api/visits' && method === 'POST') {
    const data = await readBody(req, 1024 * 1024);
    db.prepare(
      'insert into visits (page, user_agent, referrer, created_at) values (?, ?, ?, ?)'
    ).run(
      String(data.page || 'feed').slice(0, 40),
      String(data.userAgent || req.headers['user-agent'] || '').slice(0, 200),
      String(data.referrer || '').slice(0, 200),
      Date.now()
    );
    db.prepare('delete from visits where id not in (select id from visits order by id desc limit 5000)').run();
    sendJson(res, 201, { ok: true });
    return true;
  }

  if (pathname === '/api/admin/visits' && method === 'GET') {
    const user = requireAdmin(req, res);
    if (!user) return true;
    const rows = db.prepare('select * from visits order by created_at desc limit 60').all();
    sendJson(res, 200, {
      visits: rows.map((v) => ({ at: v.created_at, ua: v.user_agent || '', page: v.page || '' }))
    });
    return true;
  }

  return false;
}

/* ------------------------- الملفات الثابتة ------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.sql': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

function serveFile(res, file, options) {
  const opts = options || {};
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': opts.cache || 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(file).pipe(res);
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { rel = pathname; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const clean = rel.replace(/^\/+/, '');

  if (clean.split('/')[0] === 'data' || clean.split('/')[0] === 'node_modules' || clean.split('/')[0] === 'media') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  if (clean.startsWith('.') || clean.indexOf('/.') >= 0) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const file = path.normalize(path.join(ROOT, clean));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  serveFile(res, file);
}

function serveMedia(req, res, pathname) {
  const name = path.basename(pathname);
  if (!name || name !== pathname.replace(/^\/media\//, '')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  serveFile(res, path.join(MEDIA_DIR, name), { cache: 'public, max-age=31536000, immutable' });
}

/* ------------------------- الخادم ------------------------- */
const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = new URL(req.url || '/', 'http://localhost').pathname;
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  try {
    if (pathname.startsWith('/api/')) {
      const handled = await handleApi(req, res, pathname);
      if (!handled) fail(res, 404, 'المسار غير موجود.');
      return;
    }
    if (pathname.startsWith('/media/')) {
      serveMedia(req, res, pathname);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Allow': 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }
    serveStatic(req, res, pathname);
  } catch (err) {
    if (res.headersSent) { try { res.end(); } catch (e) {} return; }
    const status = Number(err && err.status) || 500;
    if (status >= 500) console.error(err);
    fail(res, status, status >= 500 ? 'حدث خطأ في السيرفر.' : (err.message || 'تعذر تنفيذ الطلب.'));
  }
});

server.listen(PORT, HOST, () => {
  console.log('ميدياشير يعمل على: http://localhost:' + PORT);
  console.log('قاعدة البيانات: ' + DB_FILE);
  if (seededAdmin) {
    console.log('تم إنشاء حساب الإدارة: ' + ADMIN_USERNAME + ' / ' + ADMIN_PASSWORD);
    console.log('غيّر كلمة المرور قبل النشر على الإنترنت (MS_ADMIN_PASSWORD).');
  }
});

process.on('SIGINT', () => {
  try { db.close(); } catch (e) {}
  process.exit(0);
});
