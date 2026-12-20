// Builds the downloadable apps into ./dist/apps:
//   Xenoline-windows.exe   a single Windows program (Node runtime + Xenoline), no install needed
//   Xenoline-macOS.zip     an installer for Mac: unzip, then double-click Install Xenoline.command
// Usage: node scripts/build-apps.js   (needs internet for the Node runtimes; uses postject to add the app)
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const OUT = path.join(ROOT, 'dist', 'apps');
const NODE_VERSION = process.version.replace(/^v/, '');   // match the Node that builds the blob
const WEB_FILES = ['index.html', 'login.html', 'xenoline-icon-512.png', 'apple-touch-icon.png', 'favicon-32.png', 'xenoline-logo.svg'];

function listVendor(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listVendor(p));
    else out.push(p);
  }
  return out;
}
function download(url, dest) {
  return new Promise((resolve, reject) => {
    const get = u => https.get(u, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return get(res.headers.location);
      if (res.statusCode !== 200) return reject(new Error(url + ' -> ' + res.statusCode));
      const f = fs.createWriteStream(dest);
      res.pipe(f);
      f.on('finish', () => f.close(resolve));
    }).on('error', reject);
    get(url);
  });
}
function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

async function main() {
  rmrf(BUILD); fs.mkdirSync(BUILD, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  // 1. The app bundle: server.js plus every web file, keyed by its path
  const assets = {};
  for (const f of WEB_FILES) assets[f] = path.join(ROOT, f);
  for (const f of listVendor(path.join(ROOT, 'vendor'))) assets[path.relative(ROOT, f).split(path.sep).join('/')] = f;
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(BUILD, 'bundle.js'));
  fs.writeFileSync(path.join(BUILD, 'sea-config.json'), JSON.stringify({ main: path.join(BUILD, 'bundle.js'), output: path.join(BUILD, 'sea-prep.blob'), disableExperimentalSEAWarning: true, assets }, null, 2));
  execFileSync(process.execPath, ['--experimental-sea-config', path.join(BUILD, 'sea-config.json')], { stdio: 'inherit' });

  // postject adds the blob to a copy of the Node binary
  execFileSync('npm', ['install', '--prefix', BUILD, 'postject@1.0.0-alpha.6'], { stdio: 'inherit', shell: process.platform === 'win32' });
  const postject = path.join(BUILD, 'node_modules', 'postject', 'dist', 'cli.js');
  const inject = (exeIn, exeOut) => execFileSync(process.execPath, [postject, exeOut, 'NODE_SEA_BLOB', path.join(BUILD, 'sea-prep.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' }) && fs.copyFileSync(exeIn, exeOut);

  // 2. Windows: the matching Node for Windows, with the app injected
  const winZip = path.join(BUILD, 'node-win.zip');
  await download(`https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-win-x64.zip`, winZip);
  execFileSync('unzip', ['-q', '-o', winZip, '-d', BUILD]);
  const winNode = path.join(BUILD, `node-v${NODE_VERSION}-win-x64`, 'node.exe');
  const winOut = path.join(BUILD, 'Xenoline-windows.exe');
  fs.copyFileSync(winNode, winOut);
  execFileSync(process.execPath, [postject, winOut, 'NODE_SEA_BLOB', path.join(BUILD, 'sea-prep.blob'), '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], { stdio: 'inherit' });
  fs.copyFileSync(winOut, path.join(OUT, 'Xenoline-windows.exe'));

  // 3. macOS: a folder with the web files and a double-click installer
  const mac = path.join(BUILD, 'Xenoline-macOS');
  fs.mkdirSync(path.join(mac, 'Xenoline'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'server.js'), path.join(mac, 'Xenoline', 'server.js'));
  for (const f of WEB_FILES) fs.copyFileSync(path.join(ROOT, f), path.join(mac, 'Xenoline', f));
  fs.cpSync(path.join(ROOT, 'vendor'), path.join(mac, 'Xenoline', 'vendor'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'scripts', 'mac', 'Install Xenoline.command'), path.join(mac, 'Install Xenoline.command'));
  fs.chmodSync(path.join(mac, 'Install Xenoline.command'), 0o755);
  spawnSync('zip', ['-qr', path.join(OUT, 'Xenoline-macOS.zip'), 'Xenoline-macOS'], { cwd: BUILD, stdio: 'inherit' });

  console.log('built:', fs.readdirSync(OUT).map(f => f + ' (' + fs.statSync(path.join(OUT, f)).size + ' bytes)').join(', '));
}
main().catch(e => { console.error(e); process.exit(1); });
