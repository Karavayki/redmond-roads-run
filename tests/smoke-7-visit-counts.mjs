// The visit counter (src/visits.js), checked without counting anything: its requests are caught here and never leave
// the test. The page is opened under its public address, answered by the local files.
export default async function visitCounts({ browser, port, check }) {
  const home = 'https://karavayki.github.io/redmond-roads-run/';
  const open = async ({ person, blocked = false }) => {
    const p = await browser.newPage({ viewport: { width: 640, height: 360 } });
    const counts = [],
      errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route(home + '**', async (r) => {
      const response = await r.fetch({ url: r.request().url().replace(home, `http://127.0.0.1:${port}/`) });
      await r.fulfill({ response });
    });
    await p.route('https://karavayki.goatcounter.com/**', (r) => {
      counts.push(new URL(r.request().url()).searchParams);
      return blocked ? r.abort() : r.fulfill({ status: 200, body: '' });
    });
    if (person) await p.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
    await p.goto(home + '?start=Cleveland%20Street');
    await p.waitForFunction(() => window.__rr && window.__rr.world, null, { timeout: 600000 });
    await p.evaluate(async () => {
      await window.__rr.chooseStart('15670 NE 85th St'); // a full address, typed in the start search
      await window.__rr.startRun('free');
    });
    await p.waitForTimeout(5000);
    await p.close();
    return { names: counts.map((c) => c.get('p')), sent: counts.join(' '), errors };
  };

  const robot = await open({ person: false });
  check(robot.names.length === 0 && !robot.errors.length, 'an automated browser is never counted', robot.names.join(' '));

  const person = await open({ person: true });
  const want = ['/redmond-roads-run/', 'start', 'mode-free-roam', 'used-start-search'];
  check(
    person.names.join(' ') === want.map((n, i) => (i ? `redmond-roads-run/${n}` : n)).join(' ') && !person.errors.length,
    'a visit, the start of play and the mode are counted',
    person.names.concat(person.errors).join(' '),
  );
  check(
    person.sent !== '' && !/cleveland|15670|85th|start=/i.test(person.sent),
    'no count carries the start link, a street or a typed address',
  );

  const shut = await open({ person: true, blocked: true });
  check(
    shut.names.length > 0 && !shut.errors.length,
    'the game plays the same when the counter is blocked',
    shut.errors.join(' '),
  );
}
