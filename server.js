// Illustrate local server. No dependencies: serves this folder on http://localhost:3167
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3167;
const HOST = '127.0.0.1';
const ROOT = __dirname;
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
const PROJECTS = path.join(ROOT, 'projects');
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

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/api/projects' || urlPath.startsWith('/api/projects/')) {
    handleProjects(req, res, urlPath);
    return;
  }
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.normalize(path.join(ROOT, urlPath));

  // Never serve anything outside this folder
  if (!filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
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

server.listen(PORT, HOST, () => {
  console.log('Illustrate is running at http://localhost:' + PORT);
  console.log('Close this window to stop it.');
});
