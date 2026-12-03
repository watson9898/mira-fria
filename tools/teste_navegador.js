// Testa o Mira Fria: carrega, abre missão, usa a luneta, atira e mede fps.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
(async () => {
  const [url, out, w = '1280', h = '720', mi = '1'] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 400)); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => !document.getElementById('loading'), null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out + '-1menu.png' });
  await page.evaluate((i) => startMission(+i), mi);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out + '-2vista.png' });
  // aponta para o primeiro alvo e entra na luneta
  const info0 = await page.evaluate(() => {
    const t = __game.targets[0]; __game.wind.set(0,0,0); __game.holding = true; const dx = t.pos.x - PLAYER.x, dz = t.pos.z - PLAYER.z, dy = t.pos.y + (t.isPlate ? 1.76 : 1.3) - PLAYER.y;
    __game.yaw = Math.atan2(-dx, -dz); __game.pitch = Math.atan2(dy, Math.hypot(dx, dz)); setScoped(true); setZoom(10);
    return { t: [t.pos.x, t.pos.y, t.pos.z], n: people.length };
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: out + '-3luneta.png' });
  await page.evaluate(() => fire());
  await page.waitForTimeout(900);
  await page.screenshot({ path: out + '-4tiro.png' });
  await page.waitForTimeout(900);
  await page.screenshot({ path: out + '-4btiro.png' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: out + '-5depois.png' });
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(n / 2); }; requestAnimationFrame(f); }));
  const info = await page.evaluate(() => ({ state: __game.state, ammo: __game.ammo, hits: __game.hits, misses: __game.misses, dist: __game.aimDist, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, pr: renderer.getPixelRatio() }));
  console.log(JSON.stringify({ info0, info, fps, errs: errs.slice(0, 10) }));
  await browser.close();
})();
