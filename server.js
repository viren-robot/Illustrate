// Xenoline local server. No dependencies: serves this folder on http://localhost:3167
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
// Inside a packaged app (Windows .exe) the web files come from the app itself
let inSea = false;
try { inSea = require('node:sea').isSea(); } catch (e) { inSea = false; }

const PORT = Number(process.env.PORT) || 3167;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = inSea ? path.dirname(process.execPath) : __dirname;
const MAGIC = 'ILLUSTRATE/1\n';
const EXT = '.ill';
const LEGACY_EXT = '.json';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

// ---- Projects: each project is one .ill file in ./projects ----
const PROJECTS = inSea ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'Xenoline', 'projects') : path.join(ROOT, 'projects');
const NAME_RE = /^[A-Za-z0-9 _-]{1,80}$/;
fs.mkdirSync(PROJECTS, { recursive: true });

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(JSON.stringify(obj));
}

// A .ill file is MAGIC followed by base64 of the project JSON. This is obfuscation, not encryption.
function validIll(text) {
  if (!text.startsWith(MAGIC)) return false;
  try {
    const doc = JSON.parse(Buffer.from(text.slice(MAGIC.length), 'base64').toString('utf8'));
    return !!doc && Array.isArray(doc.shapes);
  } catch (e) {
    return false;
  }
}

function handleProjects(req, res, urlPath) {
  const rest = urlPath.slice('/api/projects'.length); // '' or '/<name>'
  if (rest === '' || rest === '/') {
    if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return; }
    fs.readdir(PROJECTS, (err, files) => {
      if (err) { sendJson(res, 500, { error: 'Cannot read projects folder' }); return; }
      const byName = new Map();
      files.filter(f => f.endsWith(EXT) || f.endsWith(LEGACY_EXT)).forEach(f => {
        const name = f.slice(0, f.lastIndexOf('.'));
        const modified = fs.statSync(path.join(PROJECTS, f)).mtime.toISOString();
        if (!byName.has(name) || byName.get(name).modified < modified) byName.set(name, { name, modified });
      });
      sendJson(res, 200, [...byName.values()].sort((a, b) => b.modified.localeCompare(a.modified)));
    });
    return;
  }
  const name = rest.slice(1);
  if (!NAME_RE.test(name)) { sendJson(res, 400, { error: 'Invalid project name' }); return; }
  const file = path.join(PROJECTS, name + EXT);
  const legacy = path.join(PROJECTS, name + LEGACY_EXT);

  if (req.method === 'GET') {
    fs.readFile(file, 'utf8', (err, data) => {
      if (!err) { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(data); return; }
      // Older projects saved as plain .json still open
      fs.readFile(legacy, 'utf8', (err2, old) => {
        if (err2) { sendJson(res, 404, { error: 'Project not found' }); return; }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(old);
      });
    });
    return;
  }
  if (req.method === 'PUT') {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > 20 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      if (!validIll(body)) { sendJson(res, 400, { error: 'Invalid project file' }); return; }
      fs.writeFile(file, body, err => {
        if (err) sendJson(res, 500, { error: 'Could not save' });
        else sendJson(res, 200, { ok: true, name });
      });
    });
    return;
  }
  if (req.method === 'DELETE') {
    fs.unlink(file, err1 => {
      fs.unlink(legacy, err2 => {
        if (err1 && err2) sendJson(res, 404, { error: 'Project not found' });
        else sendJson(res, 200, { ok: true });
      });
    });
    return;
  }
  sendJson(res, 405, { error: 'Method not allowed' });
}


// ---- Website features: Google sign-in, Google Drive and Box storage, optional AI ----
// Each one stays off until its keys are set in the environment. Nothing here is stored on disk:
// sessions and tokens live in memory, and the Anthropic key is only forwarded, never saved.
const env = (k, d) => process.env[k] || d;
const PUBLIC_URL = env('PUBLIC_URL', 'http://localhost:' + PORT).replace(/\/+$/, '');
const COOKIE_SECURE = PUBLIC_URL.startsWith('https://');
const PROVIDERS = {
  google: {
    label: 'Google', id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET,
    authUrl: env('GOOGLE_AUTH_URL', 'https://accounts.google.com/o/oauth2/v2/auth'),
    tokenUrl: env('GOOGLE_TOKEN_URL', 'https://oauth2.googleapis.com/token'),
    userinfoUrl: env('GOOGLE_USERINFO_URL', 'https://openidconnect.googleapis.com/v1/userinfo'),
    scope: 'openid email profile https://www.googleapis.com/auth/drive.file',
    extra: { access_type: 'offline', prompt: 'select_account consent' },
    driveApi: env('GDRIVE_API', 'https://www.googleapis.com/drive/v3'),
    driveUpload: env('GDRIVE_UPLOAD', 'https://www.googleapis.com/upload/drive/v3')
  },
  box: {
    label: 'Box', id: process.env.BOX_CLIENT_ID, secret: process.env.BOX_CLIENT_SECRET,
    authUrl: env('BOX_AUTH_URL', 'https://account.box.com/api/oauth2/authorize'),
    tokenUrl: env('BOX_TOKEN_URL', 'https://api.box.com/oauth2/token'),
    api: env('BOX_API', 'https://api.box.com/2.0'),
    upload: env('BOX_UPLOAD', 'https://upload.box.com/api/2.0')
  }
};
const configured = p => !!(PROVIDERS[p] && PROVIDERS[p].id && PROVIDERS[p].secret);
const SESSION_MS = 12 * 3600e3;
const sessions = new Map();   // session id -> { user, tokens: { google, box }, at }
const pending = new Map();    // OAuth state -> { sid, provider, at }
setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of sessions) if (now - s.at > SESSION_MS) sessions.delete(sid);
  for (const [st, v] of pending) if (now - v.at > 10 * 60e3) pending.delete(st);
}, 10 * 60e3).unref();

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(c => {
    const i = c.indexOf('=');
    if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
function sessionFor(req, res) {
  let sid = parseCookies(req).ill_sid;
  if (!sid || !sessions.has(sid)) {
    sid = crypto.randomBytes(24).toString('hex');
    sessions.set(sid, { user: null, tokens: {}, at: Date.now() });
    res.setHeader('Set-Cookie', `ill_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${COOKIE_SECURE ? '; Secure' : ''}`);
  }
  const sess = sessions.get(sid);
  sess.at = Date.now();
  return { sid, sess };
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let b = '';
    req.setEncoding('utf8');
    req.on('data', c => { b += c; if (b.length > limit) { reject(new Error('Request too large')); req.destroy(); } });
    req.on('end', () => resolve(b));
    req.on('error', reject);
  });
}
async function postForm(url, params) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  if (!r.ok) throw new Error('token request failed (' + r.status + ')');
  return r.json();
}
function storeToken(sess, p, j, prev) {
  sess.tokens[p] = { access: j.access_token, refresh: j.refresh_token || (prev && prev.refresh) || null, expires: Date.now() + (j.expires_in || 3600) * 1000 };
}
async function accessToken(sess, p) {
  const t = sess.tokens[p];
  if (!t) return null;
  if (t.expires - Date.now() > 60e3) return t.access;
  if (!t.refresh) return null;
  const P = PROVIDERS[p];
  storeToken(sess, p, await postForm(P.tokenUrl, { grant_type: 'refresh_token', refresh_token: t.refresh, client_id: P.id, client_secret: P.secret }), t);
  return sess.tokens[p].access;
}

async function handleAuth(req, res, p, op) {
  if (!PROVIDERS[p]) return sendJson(res, 404, { error: 'Unknown provider' }), true;
  if (op === 'logout' && req.method === 'POST') {
    const sid = parseCookies(req).ill_sid;
    if (sid) sessions.delete(sid);
    sendJson(res, 200, { ok: true });
    return true;
  }
  if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' }), true;
  if (!configured(p)) return sendJson(res, 404, { error: PROVIDERS[p].label + ' is not set up on this server' }), true;
  const P = PROVIDERS[p];
  if (op === 'start') {
    const { sid } = sessionFor(req, res);
    const state = crypto.randomBytes(16).toString('hex');
    pending.set(state, { sid, provider: p, at: Date.now() });
    const q = new URLSearchParams(Object.assign({
      client_id: P.id, redirect_uri: PUBLIC_URL + '/auth/' + p + '/callback', response_type: 'code', state
    }, P.scope ? { scope: P.scope } : {}, P.extra || {}));
    res.writeHead(302, { Location: P.authUrl + '?' + q.toString() });
    res.end();
    return true;
  }
  if (op === 'callback') {
    const { sid, sess } = sessionFor(req, res);
    const state = new URL(req.url, PUBLIC_URL).searchParams.get('state') || '';
    const st = pending.get(state);
    pending.delete(state);
    const code = new URL(req.url, PUBLIC_URL).searchParams.get('code');
    let ok = !!(st && st.provider === p && st.sid === sid && code);
    if (ok) {
      try {
        const j = await postForm(P.tokenUrl, { grant_type: 'authorization_code', code, redirect_uri: PUBLIC_URL + '/auth/' + p + '/callback', client_id: P.id, client_secret: P.secret });
        storeToken(sess, p, j, null);
        if (p === 'google') {
          const r = await fetch(P.userinfoUrl, { headers: { Authorization: 'Bearer ' + j.access_token } });
          const u = await r.json();
          sess.user = { email: u.email || null, name: u.name || null };
        }
      } catch (e) { ok = false; }
    }
    res.writeHead(302, { Location: '/?auth=' + (ok ? 'ok' : 'failed') + '&provider=' + p });
    res.end();
    return true;
  }
  return sendJson(res, 404, { error: 'Not found' }), true;
}

// ---- Cloud files: one folder called Illustrate in Google Drive or Box ----
const CLOUD_FOLDER = 'Illustrate';
async function driveGet(sess, url, opts) {
  const tok = await accessToken(sess, 'google');
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {});
  return fetch(url, o);
}
async function driveFolder(sess, create) {
  const P = PROVIDERS.google;
  const q = encodeURIComponent("mimeType='application/vnd.google-apps.folder' and name='" + CLOUD_FOLDER + "' and trashed=false");
  let r = await driveGet(sess, P.driveApi + '/files?q=' + q + '&fields=files(id,name)');
  if (!r.ok) throw new Error('Google Drive list failed (' + r.status + ')');
  const hit = (await r.json()).files[0];
  if (hit) return hit.id;
  if (!create) return null;
  r = await driveGet(sess, P.driveApi + '/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: CLOUD_FOLDER, mimeType: 'application/vnd.google-apps.folder' }) });
  if (!r.ok) throw new Error('Google Drive could not create the folder (' + r.status + ')');
  return (await r.json()).id;
}
async function driveFileId(sess, folderId, name) {
  const q = encodeURIComponent("'" + folderId + "' in parents and name='" + name + "' and trashed=false");
  const r = await driveGet(sess, PROVIDERS.google.driveApi + '/files?q=' + q + '&fields=files(id,name)');
  if (!r.ok) throw new Error('Google Drive list failed (' + r.status + ')');
  const hit = (await r.json()).files[0];
  return hit ? hit.id : null;
}
async function boxGet(sess, url, opts) {
  const tok = await accessToken(sess, 'box');
  const o = Object.assign({}, opts || {});
  o.headers = Object.assign({ Authorization: 'Bearer ' + tok }, o.headers || {});
  return fetch(url, o);
}
async function boxFolder(sess, create) {
  const P = PROVIDERS.box;
  let r = await boxGet(sess, P.api + '/folders/0/items?limit=1000&fields=name,type,id');
  if (!r.ok) throw new Error('Box list failed (' + r.status + ')');
  const hit = (await r.json()).entries.find(e => e.type === 'folder' && e.name === CLOUD_FOLDER);
  if (hit) return hit.id;
  if (!create) return null;
  r = await boxGet(sess, P.api + '/folders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: CLOUD_FOLDER, parent: { id: '0' } }) });
  if (!r.ok) throw new Error('Box could not create the folder (' + r.status + ')');
  return (await r.json()).id;
}
async function boxFileId(sess, folderId, name) {
  const r = await boxGet(sess, PROVIDERS.box.api + '/folders/' + folderId + '/items?limit=1000&fields=name,type,id');
  if (!r.ok) throw new Error('Box list failed (' + r.status + ')');
  const hit = (await r.json()).entries.find(e => e.type === 'file' && e.name === name);
  return hit ? hit.id : null;
}
async function handleCloud(req, res, p, op, query) {
  if (!['drive', 'box'].includes(p)) return sendJson(res, 404, { error: 'Unknown storage' }), true;
  const tokenKey = p === 'drive' ? 'google' : 'box';
  if (!configured(tokenKey)) return sendJson(res, 404, { error: (p === 'drive' ? 'Google Drive' : 'Box') + ' is not set up on this server' }), true;
  const { sess } = sessionFor(req, res);
  if (!sess.tokens[tokenKey]) return sendJson(res, 401, { error: 'Sign in with ' + (p === 'drive' ? 'Google' : 'Box') + ' first' }), true;
  const name = query.get('name') || '';
  if (op !== 'files' && !/^[A-Za-z0-9 _-]{1,80}$/.test(name)) return sendJson(res, 400, { error: 'Invalid project name' }), true;
  const P = PROVIDERS.google;
  try {
    if (op === 'files' && req.method === 'GET') {
      let names;
      if (p === 'drive') {
        const f = await driveFolder(sess, false);
        if (!f) return sendJson(res, 200, []), true;
        const q = encodeURIComponent("'" + f + "' in parents and name contains '.ill' and trashed=false");
        const r = await driveGet(sess, P.driveApi + '/files?q=' + q + '&fields=files(id,name)&pageSize=200');
        if (!r.ok) throw new Error('Google Drive list failed (' + r.status + ')');
        names = (await r.json()).files.map(e => e.name).filter(n => n.endsWith('.ill'));
      } else {
        const f = await boxFolder(sess, false);
        if (!f) return sendJson(res, 200, []), true;
        const r = await boxGet(sess, PROVIDERS.box.api + '/folders/' + f + '/items?limit=1000&fields=name,type,id');
        if (!r.ok) throw new Error('Box list failed (' + r.status + ')');
        names = (await r.json()).entries.filter(e => e.type === 'file' && e.name.endsWith('.ill')).map(e => e.name);
      }
      sendJson(res, 200, names.map(n => ({ name: n.slice(0, -4) })));
      return true;
    }
    if (op === 'file' && req.method === 'GET') {
      let text = null;
      if (p === 'drive') {
        const f = await driveFolder(sess, false), id = f && await driveFileId(sess, f, name + '.ill');
        if (id) {
          const r = await driveGet(sess, P.driveApi + '/files/' + id + '?alt=media');
          if (r.ok) text = await r.text();
        }
      } else {
        const f = await boxFolder(sess, false), id = f && await boxFileId(sess, f, name + '.ill');
        if (id) {
          const r = await boxGet(sess, PROVIDERS.box.api + '/files/' + id + '/content');
          if (r.ok) text = await r.text();
        }
      }
      if (text === null) return sendJson(res, 404, { error: 'File not found' }), true;
      if (!validIll(text)) return sendJson(res, 400, { error: 'Not a Xenoline file' }), true;
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(text);
      return true;
    }
    if (op === 'file' && req.method === 'PUT') {
      const text = await readBody(req, 20 * 1024 * 1024);
      if (!validIll(text)) return sendJson(res, 400, { error: 'Invalid project file' }), true;
      const file = name + '.ill';
      if (p === 'drive') {
        const folder = await driveFolder(sess, true);
        let id = await driveFileId(sess, folder, file);
        if (!id) {
          const r = await driveGet(sess, P.driveApi + '/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: file, parents: [folder] }) });
          if (!r.ok) throw new Error('Google Drive save failed (' + r.status + ')');
          id = (await r.json()).id;
        }
        const r = await driveGet(sess, P.driveUpload + '/files/' + id + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: text });
        if (!r.ok) throw new Error('Google Drive save failed (' + r.status + ')');
      } else {
        const folder = await boxFolder(sess, true);
        const id = await boxFileId(sess, folder, file);
        const fd = new FormData();
        const url = id ? PROVIDERS.box.upload + '/files/' + id + '/content' : PROVIDERS.box.upload + '/files/content';
        if (!id) fd.append('attributes', JSON.stringify({ name: file, parent: { id: folder } }));
        fd.append('file', new Blob([text], { type: 'application/octet-stream' }), file);
        const r = await boxGet(sess, url, { method: 'POST', body: fd });
        if (!r.ok) throw new Error('Box save failed (' + r.status + ')');
      }
      sendJson(res, 200, { ok: true, name });
      return true;
    }
    return sendJson(res, 405, { error: 'Method not allowed' }), true;
  } catch (e) {
    sendJson(res, 502, { error: e.message || 'Cloud request failed' });
    return true;
  }
}

// ---- Optional AI: the browser sends the user's own Anthropic key with each request; it is not stored ----
const AI_SYSTEM = 'You draw simple vector illustrations for a design editor. Reply with only JSON in this form: ' +
  '{"shapes":[{"type":"rect" or "ellipse","x":number,"y":number,"w":number,"h":number,"fill":"#rrggbb"}]}. ' +
  'Use an artboard of 800 by 600 units with the origin at the top left. Use at most 40 shapes. No text, no other keys.';
function parseShapes(text) {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let j;
  try { j = JSON.parse(text.slice(a, b + 1)); } catch (e) { return null; }
  if (!j || !Array.isArray(j.shapes)) return null;
  const num = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v)) ? Math.min(hi, Math.max(lo, v)) : d;
  const shapes = j.shapes.slice(0, 40).filter(s => s && (s.type === 'rect' || s.type === 'ellipse')).map(s => ({
    type: s.type,
    x: num(s.x, -2000, 4000, 0), y: num(s.y, -2000, 4000, 0),
    w: num(s.w, 1, 4000, 50), h: num(s.h, 1, 4000, 50),
    fill: /^#[0-9a-f]{6}$/i.test(s.fill) ? s.fill : '#4f8cff'
  }));
  return shapes.length ? shapes : null;
}
async function handleAi(req, res) {
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed' }), true;
  const key = String(req.headers['x-ai-key'] || req.headers['x-anthropic-key'] || '');
  if (key.length < 20 || /\s/.test(key)) return sendJson(res, 400, { error: 'Add your API key first' }), true;
  // Anthropic keys start with sk-ant-, NVIDIA keys start with nvapi-
  const provider = key.startsWith('nvapi-') ? 'nvidia' : key.startsWith('sk-ant-') ? 'anthropic' : null;
  if (!provider) return sendJson(res, 400, { error: 'Use an Anthropic key (sk-ant-...) or an NVIDIA key (nvapi-...)' }), true;
  let prompt = '';
  try { prompt = String(JSON.parse(await readBody(req, 4000)).prompt || '').trim().slice(0, 1000); } catch (e) {}
  if (!prompt) return sendJson(res, 400, { error: 'Describe what to draw' }), true;
  try {
    let r, text = '';
    if (provider === 'anthropic') {
      r = await fetch(env('ANTHROPIC_URL', 'https://api.anthropic.com/v1/messages'), {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: env('ANTHROPIC_MODEL', 'claude-sonnet-5-5'), max_tokens: 2000, system: AI_SYSTEM, messages: [{ role: 'user', content: prompt }] })
      });
    } else {
      r = await fetch(env('NVIDIA_URL', 'https://integrate.api.nvidia.com/v1/chat/completions'), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: JSON.stringify({ model: env('NVIDIA_MODEL', 'meta/llama-3.1-70b-instruct'), max_tokens: 2000, messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: prompt }] })
      });
    }
    if (r.status === 401 || r.status === 403) return sendJson(res, 401, { error: (provider === 'anthropic' ? 'Anthropic' : 'NVIDIA') + ' rejected this key' }), true;
    if (!r.ok) return sendJson(res, 502, { error: (provider === 'anthropic' ? 'Anthropic' : 'NVIDIA') + ' request failed (' + r.status + ')' }), true;
    const j = await r.json();
    text = provider === 'anthropic'
      ? (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('')
      : ((j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '');
    const shapes = parseShapes(text);
    if (!shapes) return sendJson(res, 502, { error: 'Could not read a drawing from the reply. Try a simpler description.' }), true;
    sendJson(res, 200, { shapes });
  } catch (e) {
    sendJson(res, 502, { error: 'Could not reach the AI service' });
  }
  return true;
}

// Checks a key with one tiny request before it is accepted. The key is not stored.
async function checkKey(key) {
  const provider = key.startsWith('nvapi-') ? 'nvidia' : key.startsWith('sk-ant-') ? 'anthropic' : null;
  if (!provider) return { ok: false, error: 'Use an Anthropic key (sk-ant-...) or an NVIDIA key (nvapi-...)' };
  const name = provider === 'anthropic' ? 'Anthropic' : 'NVIDIA';
  try {
    const r = provider === 'anthropic'
      ? await fetch(env('ANTHROPIC_URL', 'https://api.anthropic.com/v1/messages'), {
          method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: env('ANTHROPIC_MODEL', 'claude-sonnet-5-5'), max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }) })
      : await fetch(env('NVIDIA_URL', 'https://integrate.api.nvidia.com/v1/chat/completions'), {
          method: 'POST', headers: { Authorization: 'Bearer ' + key, 'content-type': 'application/json' },
          body: JSON.stringify({ model: env('NVIDIA_MODEL', 'meta/llama-3.1-70b-instruct'), max_tokens: 1, messages: [{ role: 'user', content: 'ping' }] }) });
    if (r.status === 401 || r.status === 403) return { ok: false, error: name + ' did not accept this key' };
    if (!r.ok) return { ok: false, error: 'Could not check the key with ' + name + ' (' + r.status + ')' };
    return { ok: true, provider, name };
  } catch (e) {
    return { ok: false, error: 'Could not reach ' + name };
  }
}

// Routes for sign-in, cloud storage, session info and AI. Returns true when it answered.
async function handleWeb(req, res, urlPath) {
  const url = new URL(req.url, PUBLIC_URL);
  if (urlPath === '/api/session' && req.method === 'GET') {
    const { sess } = sessionFor(req, res);
    sendJson(res, 200, {
      providers: { google: configured('google'), drive: configured('google'), box: configured('box') },
      connected: { drive: !!sess.tokens.google, box: !!sess.tokens.box },
      user: sess.user, ai: true
    });
    return true;
  }
  if (urlPath === '/api/ai') return handleAi(req, res);
  if (urlPath === '/api/key/verify' && req.method === 'POST') {
    const { sess } = sessionFor(req, res);
    let key = '';
    try { key = String(JSON.parse(await readBody(req, 4000)).key || '').trim(); } catch (e) {}
    if (key.length < 20 || /\s/.test(key)) { sendJson(res, 400, { ok: false, error: 'Enter the full key' }); return true; }
    const r = await checkKey(key);
    if (r.ok) sess.keyOk = true;
    sendJson(res, r.ok ? 200 : 400, r);
    return true;
  }
  let m = urlPath.match(/^\/auth\/(google|box)\/(start|callback)$/);
  if (m) return handleAuth(req, res, m[1], m[2]);
  if (urlPath === '/auth/logout') return handleAuth(req, res, 'google', 'logout');
  m = urlPath.match(/^\/api\/cloud\/(drive|box)\/(files|file)$/);
  if (m) return handleCloud(req, res, m[1], m[2], url.searchParams);
  return false;
}

const server = http.createServer(async (req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/api/projects' || urlPath.startsWith('/api/projects/')) {
    handleProjects(req, res, urlPath);
    return;
  }
  if (urlPath.startsWith('/api/') || urlPath.startsWith('/auth/')) {
    try {
      if (await handleWeb(req, res, urlPath)) return;
    } catch (e) {
      if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
      return;
    }
  }
  // When Google sign-in is set up, the editor page is only served to signed-in users
  if (urlPath === '/login') urlPath = '/login.html';
  if (configured('google') && (urlPath === '/' || urlPath === '/index.html' || urlPath === '/login.html')) {
    const { sess } = sessionFor(req, res);
    const signedIn = !!(sess.user || sess.keyOk);
    if (!signedIn && urlPath !== '/login.html') { res.writeHead(302, { Location: '/login' }); res.end(); return; }
    if (signedIn && urlPath === '/login.html') { res.writeHead(302, { Location: '/' }); res.end(); return; }
  }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(ROOT, urlPath));

  // Never serve anything outside this folder
  if (!filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }

  if (inSea) {
    const key = urlPath.replace(/^\/+/, '');
    let body = null;
    try { body = require('node:sea').getAsset(key); } catch (e) { body = null; }
    if (!body) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(key).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(Buffer.from(body));
    return;
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const type = TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error('Port ' + PORT + ' is already in use. Close the other program using it, then run run.bat again.');
  } else {
    console.error(err);
  }
  process.exit(1);
});

// On a host where the app files cannot be built in advance (BUILD_APPS=1), build the downloads at startup
if (process.env.BUILD_APPS === '1' && !fs.existsSync(path.join(ROOT, 'apps', 'Xenoline-windows.exe'))) {
  console.log('Building the download apps in the background...');
  require('child_process').spawn(process.execPath, [path.join(ROOT, 'scripts', 'build-apps.js')], { cwd: ROOT, stdio: 'inherit' })
    .on('exit', code => console.log('App build finished with code ' + code));
}

server.listen(PORT, HOST, () => {
  console.log('Xenoline is running at http://localhost:' + PORT);
  console.log('Close this window to stop it.');
});
