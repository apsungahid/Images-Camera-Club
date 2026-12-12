const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { startTestApp } = require('./helpers');
const { createAccessCode } = require('../src/lib/codes');

let t;
let admin;
test.before(async () => {
  t = await startTestApp();
  const { code } = createAccessCode(t.db, { purpose: 'invite', role: 'admin', days: 1 });
  admin = t.client();
  await admin.get('/join');
  await admin.post('/join', { code });
  await admin.get('/join/account');
  await admin.post('/join/account', { display_name: 'Club Admin', username: 'boss', password: 'a-long-password', password_confirm: 'a-long-password' });
});
test.after(async () => { await t.close(); });

// A logo with a transparent margin around two coloured blocks (transparent between them).
const block = { create: { width: 200, height: 200, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 1 } } };
const pngLogo = () => sharp({ create: { width: 900, height: 500, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: block, top: 150, left: 150 }, { input: block, top: 150, left: 550 }])
  .png().toBuffer();
const svgLogo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#123456"/></svg>');
const row = (name) => t.db.prepare('SELECT * FROM partners WHERE name = ?').get(name);
const logo = async (buffer, name = 'logo.png', type = 'image/png') => ({ field: 'logo', buffer, name, type });

test('admin adds a sponsor with a logo and link; transparency kept and margins trimmed', async () => {
  await admin.get('/admin/partners');
  const r = await admin.upload('/admin/partners', { name: 'Cebu Camera Center', kind: 'sponsor', url: 'cebucamera.example.com', visible: '1' }, await logo(await pngLogo()));
  assert.equal(r.status, 302, r.text.slice(0, 300));
  const p = row('Cebu Camera Center');
  assert.equal(p.url, 'https://cebucamera.example.com/');
  assert.match(p.logo_key, /^logos\/[0-9a-f]{24}\.webp$/);
  const meta = await sharp(path.join(t.config.uploadsDir, p.logo_key)).metadata();
  assert.equal(meta.hasAlpha, true);
  assert.deepEqual([meta.width, meta.height], [600, 200], 'empty margins trimmed');
});

test('SVG logos are turned into pictures; partners without a link are not clickable', async () => {
  const r = await admin.upload('/admin/partners', { name: 'Lens Society', kind: 'partner', url: '', visible: '1' }, await logo(svgLogo, 'logo.svg', 'image/svg+xml'));
  assert.equal(r.status, 302, r.text.slice(0, 300));
  assert.match(row('Lens Society').logo_key, /\.webp$/);
});

test('the homepage shows sponsors then partners, links go through the leaving note', async () => {
  const home = (await t.client().get('/')).text;
  assert.ok(home.indexOf('Our sponsors') < home.indexOf('Our partners'));
  assert.match(home, /<a class="partner-logo" href="https:\/\/cebucamera.example.com\/" data-leave data-leave-name="Cebu Camera Center"/);
  assert.match(home, /<span class="partner-logo" title="Lens Society">/);
  assert.match(home, /data-leave-dialog/);
});

test('hidden partners are not shown; bad links and missing logos are refused', async () => {
  const p = row('Lens Society');
  await admin.post(`/admin/partners/${p.id}/visible`, {});
  assert.doesNotMatch((await t.client().get('/')).text, /Lens Society/);

  const noLogo = await admin.upload('/admin/partners', { name: 'No Logo Inc', kind: 'partner', url: '' }, null);
  assert.equal(noLogo.status, 400);
  assert.match(noLogo.text, /choose the logo/);
  const badUrl = await admin.upload('/admin/partners', { name: 'Bad Link', kind: 'partner', url: 'javascript:alert(1)' }, await logo(await pngLogo()));
  assert.equal(badUrl.status, 400);
  assert.equal(row('Bad Link'), undefined);
});

test('order can be changed; editing replaces the logo and deleting removes it', async () => {
  await admin.upload('/admin/partners', { name: 'Second Sponsor', kind: 'sponsor', url: 'https://second.example.com', visible: '1' }, await logo(await pngLogo()));
  const order = () => t.db.prepare("SELECT name FROM partners WHERE kind = 'sponsor' ORDER BY position, id").pluck().all();
  assert.deepEqual(order(), ['Cebu Camera Center', 'Second Sponsor']);
  await admin.post(`/admin/partners/${row('Second Sponsor').id}/move`, { dir: 'up' });
  assert.deepEqual(order(), ['Second Sponsor', 'Cebu Camera Center']);

  const p = row('Cebu Camera Center');
  await admin.get(`/admin/partners/${p.id}`);
  await admin.upload(`/admin/partners/${p.id}`, { name: 'Cebu Camera Centre', kind: 'sponsor', url: p.url, visible: '1' }, await logo(await pngLogo()));
  const after = row('Cebu Camera Centre');
  assert.notEqual(after.logo_key, p.logo_key);
  await new Promise((done) => { setTimeout(done, 50); });
  assert.ok(!fs.existsSync(path.join(t.config.uploadsDir, p.logo_key)), 'old logo removed');

  await admin.post(`/admin/partners/${after.id}/delete`, {});
  await new Promise((done) => { setTimeout(done, 50); });
  assert.equal(row('Cebu Camera Centre'), undefined);
  assert.ok(!fs.existsSync(path.join(t.config.uploadsDir, after.logo_key)));
});

test('only administrators manage partners', async () => {
  assert.equal((await t.client().get('/admin/partners')).status, 302);
});
