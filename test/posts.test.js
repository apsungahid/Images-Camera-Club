const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { startTestApp } = require('./helpers');
const { createAccessCode } = require('../src/lib/codes');

let t;
let admin;
let member;
test.before(async () => {
  t = await startTestApp();
  admin = await signedIn('admin');
  member = await signedIn('member');
});
test.after(async () => { await t.close(); });

async function signedIn(role) {
  const { code } = createAccessCode(t.db, { purpose: 'invite', role, days: 1 });
  const c = t.client();
  await c.get('/join');
  await c.post('/join', { code });
  await c.get('/join/account');
  await c.post('/join/account', { display_name: `${role} person`, username: `${role}1`, password: 'a-long-password', password_confirm: 'a-long-password' });
  return c;
}

const picture = (width = 2400, height = 1600) => sharp({ create: { width, height, channels: 3, background: { r: 40, g: 80, b: 120 } } })
  .jpeg().withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '10/1 18/1 0/1' } }).toBuffer();
const file = async (buffer) => ({ field: 'image', buffer: buffer || await picture(), name: 'poster.jpg' });
const media = (key) => path.join(t.config.uploadsDir, key);
const eventRow = (title) => t.db.prepare('SELECT * FROM events WHERE title = ?').get(title);

const walk = { title: 'Sunrise walk: Fort San Pedro', kind: 'photowalk', visibility: 'public', starts_at: '2099-03-14T05:30', ends_at: '', location: 'Fort San Pedro', description: 'Bring a tripod.' };

test('an activity can be added with a picture: resized, location data removed, shown left of the details', async () => {
  await admin.get('/admin/events');
  const r = await admin.upload('/admin/events', walk, await file());
  assert.equal(r.status, 302, r.text.slice(0, 300));
  const ev = eventRow(walk.title);
  assert.match(ev.image_key, /^posts\/[0-9a-f]{24}\.webp$/);
  const meta = await sharp(media(ev.image_key)).metadata();
  assert.equal(meta.width, 1600);
  assert.equal(meta.exif, undefined, 'no metadata kept');

  const page = await t.client().get('/events');
  assert.match(page.text, /March 2099/, 'grouped under its month');
  assert.match(page.text, new RegExp(`post-row" id="activity-${ev.id}"[\\s\\S]*?src="/media/${ev.image_key}"[\\s\\S]*?Sunrise walk`));
});

test('activities without a picture show the date instead; a bad picture saves nothing and keeps the text', async () => {
  await admin.upload('/admin/events', { ...walk, title: 'Club meeting', kind: 'meeting', starts_at: '2099-04-02T19:00' }, null);
  assert.equal(eventRow('Club meeting').image_key, null);
  assert.match((await t.client().get('/events')).text, /post-row no-image/);

  const tiny = await admin.upload('/admin/events', { ...walk, title: 'Tiny poster' }, await file(await picture(300, 200)));
  assert.equal(tiny.status, 400);
  assert.match(tiny.text, /too small/);
  assert.match(tiny.text, /value="Tiny poster"/);
  assert.equal(eventRow('Tiny poster'), undefined);
});

test('editing replaces or removes the picture and deletes the old file', async () => {
  const ev = eventRow(walk.title);
  const first = ev.image_key;
  await admin.get(`/admin/events/${ev.id}`);
  const r = await admin.upload(`/admin/events/${ev.id}`, { ...walk, title: 'Sunrise walk (moved)' }, await file());
  assert.equal(r.status, 302, r.text.slice(0, 300));
  const after = t.db.prepare('SELECT * FROM events WHERE id = ?').get(ev.id);
  assert.equal(after.title, 'Sunrise walk (moved)');
  assert.notEqual(after.image_key, first);
  await new Promise((done) => { setTimeout(done, 50); });
  assert.ok(!fs.existsSync(media(first)), 'old picture removed');

  await admin.upload(`/admin/events/${ev.id}`, { ...walk, title: 'Sunrise walk (moved)', remove_image: '1' }, null);
  assert.equal(t.db.prepare('SELECT image_key FROM events WHERE id = ?').pluck().get(ev.id), null);

  // Saving without a new file keeps the picture.
  await admin.upload(`/admin/events/${ev.id}`, walk, await file());
  const kept = t.db.prepare('SELECT image_key FROM events WHERE id = ?').pluck().get(ev.id);
  await admin.upload(`/admin/events/${ev.id}`, { ...walk, title: 'Renamed only' }, null);
  assert.equal(t.db.prepare('SELECT image_key FROM events WHERE id = ?').pluck().get(ev.id), kept);
});

test('announcements take a picture too, shown in the list and on the article', async () => {
  await admin.get('/admin/announcements');
  const r = await admin.upload('/admin/announcements', { title: 'Exhibit opening', body: 'See you at the gallery.', visibility: 'public' }, await file());
  assert.equal(r.status, 302, r.text.slice(0, 300));
  const a = t.db.prepare("SELECT * FROM announcements WHERE title = 'Exhibit opening'").get();
  assert.ok(a.image_key);
  const list = await t.client().get('/announcements');
  assert.match(list.text, new RegExp(`src="/media/${a.image_key}"`));
  assert.match((await t.client().get(`/announcements/${a.id}`)).text, /article-image/);

  await admin.post(`/admin/announcements/${a.id}/delete`, {});
  await new Promise((done) => { setTimeout(done, 50); });
  assert.ok(!fs.existsSync(media(a.image_key)), 'picture deleted with the announcement');
});

test('only administrators can post pictures, and the form token is required', async () => {
  await member.get('/account');
  assert.equal((await member.upload('/admin/events', { ...walk, title: 'Sneaky' }, await file())).status, 403);
  const stranger = t.client();
  const csrfless = await stranger.upload('/admin/events', { ...walk, title: 'Sneaky' }, await file());
  assert.ok([302, 403].includes(csrfless.status));
  assert.equal(eventRow('Sneaky'), undefined);
});
