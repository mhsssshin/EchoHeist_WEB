// Inlines the production build (dist/) into one self-contained HTML file for portals that take a single
// index.html instead of a zip: release/single_ready/index.html.
//   - the module script and stylesheet are inlined; the font (CSS url()) becomes a base64 data: URI
//   - the CrazyGames SDK <script src="https://sdk.crazygames.com/..."> stays external (it must load from CrazyGames)
//   - the Chakra Petch OFL licence ships inside the file as an HTML comment (OFL 1.1 requires it to travel with the font)
// Fails if anything except the SDK is still referenced by URL, or if the result is over 5 MB.
// usage: npm run release:single   (builds first)
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'fs';
import { join, posix } from 'path';

const DIST = 'dist', OUT_DIR = join('release', 'single_ready'), OUT = join(OUT_DIR, 'index.html');
const SDK = 'https://sdk.crazygames.com/';
const MIME = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const fail = (msg) => { console.error('single_html: ' + msg); process.exit(1); };
if (!existsSync(join(DIST, 'index.html'))) fail('dist/index.html missing: run the build first');

/** dist-relative path of a "./x" reference made from `base` (a dist-relative folder) */
const resolve = (base, ref) => posix.normalize(posix.join(base, ref.replace(/^\.\//, '')));
const read = (rel) => { const f = join(DIST, rel); if (!existsSync(f)) fail(`referenced file not found: ${rel}`); return readFileSync(f); };
const dataUri = (rel) => { const ext = rel.slice(rel.lastIndexOf('.')).toLowerCase(), mime = MIME[ext]; if (!mime) fail(`no MIME type for ${rel}`); return `data:${mime};base64,${read(rel).toString('base64')}`; };
/** CSS: every relative url(...) -> data: URI (paths are relative to the stylesheet's own folder) */
const inlineCss = (css, base) => css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => (u.startsWith('data:') ? m : `url(${dataUri(resolve(base, u))})`));
/** text placed inside <script>/<style> must not close the element early */
const guard = (s, tag) => s.replace(new RegExp(`</(${tag})`, 'gi'), '<\\/$1');

let html = readFileSync(join(DIST, 'index.html'), 'utf8');
let scripts = 0, styles = 0;
// <script type="module" crossorigin src="./assets/x.js"></script> -> inline module
html = html.replace(/<script\b([^>]*?)\ssrc="(\.\/[^"]+)"([^>]*)><\/script>/g, (m, a, src, b) => {
  const attrs = (a + b).replace(/\scrossorigin(="[^"]*")?/g, '');
  const js = read(resolve('', src)).toString('utf8');
  // "<!--" / "<script" inside inline script text switch the HTML parser into its escaped states
  if (/<!--|<script/i.test(js)) fail(`${src} contains "<!--" or "<script": cannot inline safely`);
  scripts++; return `<script${attrs}>${guard(js, 'script')}</script>`;
});
// <link rel="stylesheet" crossorigin href="./assets/x.css"> -> <style>
html = html.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="(\.\/[^"]+)"[^>]*>/g, (m, href) => {
  const rel = resolve('', href);
  styles++; return `<style>${guard(inlineCss(read(rel).toString('utf8'), posix.dirname(rel)), 'style')}</style>`;
});

// licence comment for the bundled font(s)
const lic = readdirSync(join(DIST, 'assets')).filter(f => /OFL.*\.txt$/i.test(f)).map(f => readFileSync(join(DIST, 'assets', f), 'utf8').replace(/--/g, '- -'));
if (lic.length) html = html.replace(/<html([^>]*)>/i, (m) => `${m}\n<!--\n${lic.join('\n')}\n-->`);

// checks: only the SDK may stay external; nothing relative may remain
const refs = [...html.matchAll(/\b(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith('data:') && !u.startsWith(SDK));
const cssRefs = [...html.matchAll(/url\(\s*['"]?([^'")]+)/g)].map(m => m[1]).filter(u => !u.startsWith('data:'));
if (scripts === 0) fail('no module script found to inline');
if (refs.length || cssRefs.length) fail(`still references external/relative files: ${[...refs, ...cssRefs].join(', ')}`);
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT, html);
const kb = Buffer.byteLength(html) / 1024;
if (kb > 5 * 1024) fail(`${OUT} is ${kb.toFixed(1)} KB (> 5 MB)`);
console.log(`${OUT}: ${kb.toFixed(1)} KB, inlined ${scripts} script(s) + ${styles} stylesheet(s) + assets as data: URIs; external: CrazyGames SDK only`);
