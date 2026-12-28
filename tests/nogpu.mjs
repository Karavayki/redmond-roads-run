// Starting without a graphics chip. Three cases, each in its own browser so nothing carries over:
//  1. WebGL switched off entirely (as Chrome on Linux or a Mac does now when there is no usable chip and no
//     software drawing): a plain page explains why and lists exact steps; nothing is left blank and no map data
//     is downloaded.
//  2. The browser refuses the fast-chip and smoothed-edge requests but gives a plain context: the game still starts.
//  3. Software drawing (SwiftShader): the game starts on its lightest level with the 3D picture at 480 by 270 (Lite).
export async function noGpuChecks(chromium, url, exe) {
  const out = {};
  const launch = (args) => chromium.launch({ executablePath: exe || undefined, args: ['--no-sandbox', ...args] });
  {
    const b = await launch(['--disable-webgl', '--disable-webgl2', '--disable-gpu']);
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [],
      data = [];
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('request', (r) => {
      if (/\/data\//.test(r.url())) data.push(r.url());
    });
    await p.goto(url);
    await p.waitForSelector('#nogl', { timeout: 60000 }).catch(() => {});
    out.off = await p.evaluate(() => {
      const n = document.getElementById('nogl');
      return {
        shown: !!n && n.offsetHeight > 200,
        steps: n ? n.querySelectorAll('li').length : 0,
        text: n ? n.innerText.slice(0, 1200) : '',
        loadingGone: !document.getElementById('loading'),
        retry: !!document.getElementById('ngretry'),
      };
    });
    out.off.errors = errs;
    out.off.dataRequests = data.length;
    await p.screenshot({ path: process.env.NOGL_SHOT || 'smoke-shots/nogl.png' });
    await b.close();
  }
  const soft = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  {
    const b = await launch(soft);
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    await p.addInitScript(() => {
      const g = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, a) {
        if (/webgl/.test(t) && a && (a.powerPreference === 'high-performance' || a.antialias === true)) return null;
        return g.call(this, t, a);
      };
    });
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(url);
    await p
      .waitForFunction(() => window.__rr && (window.__rr.nogl || window.__rr.world), null, { timeout: 600000 })
      .catch(() => {});
    out.picky = await p.evaluate(() => {
      const r = window.__rr || {};
      return {
        started: !!r.world,
        nogl: !!r.nogl,
        aa: r.renderer ? r.renderer.getContext().getContextAttributes().antialias : null,
      };
    });
    out.picky.errors = errs;
    await b.close();
  }
  {
    const b = await launch(soft);
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(url);
    await p.waitForFunction(() => window.__rr && window.__rr.world, null, { timeout: 600000 }).catch(() => {});
    out.soft = await p.evaluate(() => {
      const r = window.__rr,
        s = r.renderer.getDrawingBufferSize(new r.THREE.Vector2());
      return {
        soft: r.probe.soft,
        name: r.probe.name.slice(0, 60),
        level: r.aq.levels[r.aq.i],
        px: [s.x, s.y],
        resLabel: document.getElementById('resbtn').textContent,
      };
    });
    out.soft.errors = errs;
    await b.close();
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const pwm = await import(process.env.PW || 'playwright-core');
  const r = await noGpuChecks(pwm.chromium, process.argv[2], process.env.CHROME_PATH);
  console.log(JSON.stringify(r));
}
