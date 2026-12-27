// Bygger en publiceringsklar version i dist/. Klienten översätts så att äldre Chromecast förstår den.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build, transform } from 'esbuild';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), D = path.join(ROOT, 'dist'), P = path.join(D, 'public'), target = ['chrome66', 'safari14.1'], at = (...p) => path.join(ROOT, ...p);
fs.rmSync(D, { recursive: true, force: true }); fs.cpSync(at('public'), P, { recursive: true }); fs.rmSync(path.join(P, 'js'), { recursive: true });
const v = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
await build({ entryPoints: [at('public/js/main.js'), at('public/js/edit.js'), at('public/js/admin.js')], outdir: path.join(P, 'js'), bundle: true, minify: true, format: 'esm', charset: 'utf8', target, supported: { 'import-meta': true },
  plugins: [{ name: 'socket.io', setup(b) { b.onResolve({ filter: /vendor\/socket\.io\.js$/ }, () => ({ path: at('node_modules/socket.io-client/dist/socket.io.esm.min.js') })); } }] });
fs.writeFileSync(path.join(P, 'js/mic-worklet.js'), (await transform(fs.readFileSync(at('public/js/mic-worklet.js'), 'utf8'), { target, minify: true })).code);
for (const f of ['style.css', 'edit.css']) fs.writeFileSync(path.join(P, 'css', f), (await transform(fs.readFileSync(at('public/css', f), 'utf8'), { loader: 'css', target, minify: true })).code);
for (const f of ['index.html', 'edit.html', 'admin.html']) fs.writeFileSync(path.join(P, f), fs.readFileSync(path.join(P, f), 'utf8').replace(/((?:src|href)="(?:css|js|vendor)\/[^"?]+)"/g, `$1?v=${v}"`));
// Servern delar några små filer med klienten
fs.cpSync(at('server'), path.join(D, 'server'), { recursive: true }); fs.mkdirSync(path.join(D, 'shared')); 

// Analysprogrammet: hämtas av de datorer som kopplas till servern
fs.mkdirSync(path.join(D, 'analyzer')); for (const f of fs.readdirSync(at('analyzer')).filter((x) => /\.(py|txt|ps1)$/.test(x))) fs.copyFileSync(at('analyzer', f), path.join(D, 'analyzer', f));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const shared = new Set(walk(path.join(D, 'server')).flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/\/public\/js\/([\w-]+\.js)/g)].map((m) => m[1]))); // filerna hittas i serverns importer, och i deras egna
for (const f of shared) { const t = fs.readFileSync(at('public/js', f), 'utf8'); for (const m of t.matchAll(/from '\.\/([\w-]+\.js)'/g)) shared.add(m[1]); fs.writeFileSync(path.join(D, 'shared', f), t); }
for (const f of walk(path.join(D, 'server'))) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('/public/js/', '/shared/'));
const { name, version, type, dependencies } = JSON.parse(fs.readFileSync(at('package.json'), 'utf8')); for (const k of ['selfsigned']) delete dependencies[k]; // bara för https hemma
fs.writeFileSync(path.join(D, 'package.json'), JSON.stringify({ name, version, type, private: true, dependencies }, null, 2));
console.log(`Byggde version ${v} i dist/`);
