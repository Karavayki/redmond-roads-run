// Headless play-test: serves web/ locally, loads the game in Chromium (software WebGL), plays through
// the main rules by stepping the simulation directly, and fails on any page error or broken rule.
// Run with `npm test` after `npm run build`. Set CHROME_PATH to use another Chromium build.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
let pw;
try {
  pw = await import('playwright');
} catch (e) {
  pw = await import('playwright-core');
}
const { chromium } = pw;

const root = path.resolve('web');
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
};
const server = http
  .createServer((req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!p.startsWith(root) || !fs.existsSync(p)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  })
  .listen(0);
const port = server.address().port;
fs.mkdirSync('smoke-shots', { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--autoplay-policy=no-user-gesture-required',
  ],
});
const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
p.setDefaultTimeout(300000);
const errors = [],
  foreign = [];
p.on('pageerror', (e) => errors.push(e.message));
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
p.on('request', (r) => {
  const u = new URL(r.url());
  if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob'))
    foreign.push(r.url());
});

let failed = 0;
// privacy: the shipped place data names no private person and holds no house numbers
{
  const P0 = JSON.parse(fs.readFileSync(path.join(root, 'data/places.json'), 'utf8')),
    S = JSON.parse(fs.readFileSync(path.join(root, 'data/signs.json'), 'utf8'));
  const P = Object.assign({}, P0, { places: [...P0.places, ...S] }); // the places, and the businesses that carry storefront signs
  const cred =
    /(^|[\s,.(])(MD|M\.D|DDS|DMD|DO|DC|ND|NP|PA-C|RN|ARNP|LMHC|LMFT|LICSW|LMT|LAc|PhD|PsyD|CPA|CFP|Esq|Mr|Mrs|Ms|Dr|Realtor)\.?([\s,.)]|$)/;
  const badNames = P.places.filter((p) => cred.test(p[0])).map((p) => p[0]);
  const streets = new Set(JSON.parse(fs.readFileSync(path.join(root, 'data/meta.json'), 'utf8')).roadNames);
  const numbered = (P.homes || []).filter((h) => !streets.has(h[0])); // a home is labelled with a street name and nothing else
  // the public category lists are the bake's own (tools/placerules.py FOOD_CATS and DEST_CATS, and the storefront
  // categories signs may also carry, tools/signbake.py EXTRA): every shipped place must be on one
  const bakeSrc =
    fs.readFileSync(path.join(root, '..', 'tools', 'placerules.py'), 'utf8') +
    fs.readFileSync(path.join(root, '..', 'tools', 'signbake.py'), 'utf8');
  const catSet = (name) => {
    const m = bakeSrc.match(new RegExp(name + '\\s*=\\s*\\{([^}]*)\\}'));
    return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
  };
  const allowed = new Set([...catSet('FOOD_CATS'), ...catSet('DEST_CATS'), ...catSet('EXTRA'), 'building']); // 'building': named buildings, added on their own
  const offList = P.places.filter((p) => !allowed.has(p[1])).map((p) => p[1]);
  const health = P.places.filter((p) =>
    /health|clinic|medical|dental|therap|counsel|chiropract|massage|real_estate|attorney|legal|personal|beauty|home_service|professional_service|financial_service/.test(
      p[1],
    ),
  );
  console.log(
    (badNames.length ? 'FAIL ' : 'ok   ') +
      'no place name carries a personal title or credential' +
      (badNames.length ? `  (${badNames.slice(0, 3).join(', ')})` : ''),
  );
  console.log(
    (numbered.length || P.addresses ? 'FAIL ' : 'ok   ') +
      'home drop-offs name only a street, no house numbers' +
      `  (${(P.homes || []).length} streets points)`,
  );
  console.log((health.length ? 'FAIL ' : 'ok   ') + 'no health, personal-service or practitioner places are shipped');
  console.log(
    (offList.length || allowed.size < 40 ? 'FAIL ' : 'ok   ') +
      'every shipped place is in a category on the public list' +
      `  (${allowed.size} categories${offList.length ? '; not on it: ' + [...new Set(offList)].slice(0, 5).join(', ') : ''})`,
  );
  failed +=
    (badNames.length ? 1 : 0) +
    (numbered.length || P.addresses ? 1 : 0) +
    (health.length ? 1 : 0) +
    (offList.length || allowed.size < 40 ? 1 : 0);
}
const check = (ok, what, extra = '') => {
  console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? `  (${extra})` : ''));
  if (!ok) failed++;
};
const ev = (fn, arg) => p.evaluate(fn, arg);
// a check file from tests/ is one function expression, run in the game page: its source without the comment above it
// and without a closing semicolon
const pageFn = (src) =>
  src
    .replace(/^(\s*\/\/[^\n]*\n)+/, '')
    .trim()
    .replace(/;$/, '');
const shot = async (name) => {
  try {
    await ev(() => window.__rr.render(0.5));
    await p.screenshot({ path: `smoke-shots/${name}.png`, timeout: 60000 });
  } catch (e) {
    console.log(`note screenshot ${name} skipped (${e.name})`);
  }
};

// the checks, by subject, in the order they run (each part is a file beside this one)
const t = { p, ev, check, shot, browser, port, root, pageFn, errors, foreign };
for (const part of [
  '1-loading-and-drawing',
  '2-bridges-driving-and-buildings',
  '3-weather-streaming-and-map',
  '4-gameplay',
  '5-browsers-traffic-and-review',
  '6-first-run-and-search',
  '7-visit-counts',
])
  await (await import(`./smoke-${part}.mjs`)).default(t);

// starting without a graphics chip: a clear page with steps when there is no 3D at all, never a blank screen; the
// game still starts when the browser refuses the fast chip, and on software drawing it starts light
{
  const { noGpuChecks } = await import(new URL('./nogpu.mjs', import.meta.url).href);
  const ng = await noGpuChecks(chromium, `http://127.0.0.1:${port}/index.html`, process.env.CHROME_PATH);
  check(
    ng.off.shown &&
      ng.off.steps >= 4 &&
      ng.off.loadingGone &&
      ng.off.retry &&
      ng.off.errors.length === 0 &&
      ng.off.dataRequests === 0 &&
      /enable-unsafe-swiftshader/.test(ng.off.text),
    'with WebGL off, a page explains why and lists exact steps (no blank screen, no map download)',
    JSON.stringify({ ...ng.off, text: ng.off.text.slice(0, 120) }),
  );
  check(
    ng.picky.started && !ng.picky.nogl && ng.picky.errors.length === 0,
    'a browser that refuses the fast-chip and smoothed-edge requests still starts the game',
    JSON.stringify(ng.picky),
  );
  check(
    ng.soft.soft && ng.soft.level === 'lite' && ng.soft.px[0] * ng.soft.px[1] <= 480 * 270 + 1000 && ng.soft.errors.length === 0,
    'drawing in software, the game starts on Lite with the 3D picture at 480 by 270',
    JSON.stringify(ng.soft),
  );
}
await browser.close();
server.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
