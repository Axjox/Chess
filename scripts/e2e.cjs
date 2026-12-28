// Ouvre echecs.html en file:// et joue vraiment. Usage : node scripts/e2e.cjs [dossier captures]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const url = 'file://' + path.resolve(__dirname, '../echecs.html');
const out = process.argv[2];

(async () => {
  const browser = await chromium.launch();
  const open = async (opts = {}) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, ...opts })).newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(url);
    await page.waitForFunction(() => /prêt/.test(document.querySelector('#engine').textContent));
    page.shot = (n) => out && page.screenshot({ path: `${out}/${n}.png` });
    page.play = async (from, to) => {
      const box = await page.locator('cg-board').boundingBox();
      const flipped = await page.locator('.orientation-black').count();
      for (const s of [from, to]) {
        let x = s.charCodeAt(0) - 97, y = 8 - s[1];
        if (flipped) { x = 7 - x; y = 7 - y; }
        await page.mouse.click(box.x + ((x + 0.5) * box.width) / 8, box.y + ((y + 0.5) * box.height) / 8);
      }
    };
    return page;
  };

  const playGame = async () => {
    const p = await open();
    await p.shot('1-accueil');
    await p.check('[value=ines]'); await p.check('[name=color][value=w]');
    await p.click('button.main');
    await p.play('e2', 'e4');
    await p.waitForSelector('#moves tr td:nth-child(3) button');
    await p.waitForSelector('#coach .mark >> nth=1', { timeout: 15000 });
    await p.shot('2-coach');
    await p.click('[data-act=hint]');
    await p.waitForSelector('#coach h2:has-text("Indice")');
    await p.click('[data-act=hint]');
    await p.waitForSelector('#coach h2:has-text("Jouez")');
    await p.shot('3-indice');
    await p.click('[data-act=threat]');
    await p.waitForSelector('#coach h2:has-text("enace")');
    await p.click('[data-act=whatif]');
    await p.play('d1', 'g4');
    await p.waitForSelector('text=Coup d’essai');
    await p.waitForSelector('#coach .tone, #coach .bad, #coach .warn, #coach .good, #coach .neutral');
    await p.shot('4-et-si');
    await p.click('[data-act=back]');
    assert.equal(await p.locator('#moves td button').count(), 2, 'le coup d’essai ne doit pas entrer dans la partie');
    await p.reload();
    await p.waitForSelector('#moves td button');
    assert.equal(await p.locator('#moves td button').count(), 2, 'partie restaurée');
    await p.click('[data-act=undo]');
    assert.equal(await p.locator('#moves td button').count(), 0);
    await p.click('[data-act=resign]');
    await p.waitForSelector('text=gagne : abandon');
    assert.deepEqual(p.errors, []);
  };
  const history = async () => {
    const p = await open();
    await p.check('[value=ines]'); await p.check('[name=color][value=w]');
    await p.click('button.main');
    await p.play('e2', 'e4');
    await p.waitForSelector('#moves tr td:nth-child(3) button');
    await p.click('[data-act=library]');
    await p.waitForSelector('.games li:has-text("En cours")');
    await p.click('[data-open]'); // reprise
    await p.waitForSelector('#moves td button');
    await p.play('d2', 'd4');
    await p.waitForSelector('#moves tr:nth-child(2) td:nth-child(3) button', { timeout: 15000 });
    await p.click('[data-act=resign]');
    await p.click('[data-act=library]');
    await p.waitForSelector('.games li:has-text("Perdue")');
    await p.reload(); // l'historique survit au rechargement
    await p.click('[data-act=library]');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-act=exportAll]')]);
    const file = await dl.path();
    await p.setInputFiles('#pgnFile', file);
    await p.waitForSelector('text=1 déjà présente');
    await p.click('[data-del]'); await p.click('[data-del]');
    await p.waitForSelector('text=Aucune partie pour l’instant');
    await p.setInputFiles('#pgnFile', file);
    await p.waitForSelector('text=1 partie(s) importée(s)');
    await p.waitForSelector('.games li:has-text("Inès (1000) Perdue")');
    await p.click('[data-open]');
    await p.waitForSelector('#graph', { timeout: 30000 }); // analyse relancée toute seule
    await p.click('[data-act=library]');
    await p.waitForSelector('text=Précision moyenne');
    await p.shot('7-mes-parties');
    assert.deepEqual(p.errors, []);
  };
  const black = async () => {
    const p = await open({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    await p.check('[value=custom]'); await p.check('[name=color][value=b]');
    await p.click('button.main');
    await p.waitForSelector('#moves td button');
    await p.waitForSelector('#coach .mark');
    await p.shot('5-mobile-sombre');
    const w = await p.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(w <= 390, `débordement horizontal : ${w}`);
    assert.deepEqual(p.errors, []);
  };
  const importPgn = async () => {
    const p = await open();
    await p.click('summary');
    await p.fill('#import', 'pas un pgn');
    await p.click('[data-act=import]');
    await p.waitForSelector('#importErr:has-text("ni un PGN")');
    await p.fill('#import', '[White "Morphy"]\n[Black "Isouard"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0');
    await p.click('[data-act=import]');
    await p.waitForSelector('#graph', { timeout: 60000 });
    if (out) for (let i = 1; i <= 33; i++) {
      await p.locator(`[data-view="${i}"]`).click();
      console.log(`[${i}] ` + (await p.locator('#coach').innerText()).replace(/\n+/g, ' | '));
    }
    await p.locator('[data-view="19"]').click();
    await p.waitForTimeout(400);
    const at = await p.evaluate(() => [...document.querySelectorAll('cg-board piece')].filter((x) => x.cgKey === 'e7').map((x) => x.className));
    assert.deepEqual(at, ['black queen'], 'l’échiquier suit le coup choisi');
    await p.shot('6-analyse');
    assert.deepEqual(p.errors, []);
  };
  await Promise.all([playGame(), history(), black(), importPgn()]);
  await browser.close();
  console.log('e2e ok');
})().catch((e) => { console.error(e); process.exit(1); });
