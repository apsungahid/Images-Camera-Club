const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { createAccessCode } = require('../src/lib/codes');

let t;
let ana;
let ben;
test.before(async () => {
  t = await startTestApp();
  ana = await member('ana');
  ben = await member('ben');
  const cat = (name) => t.db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)').run(name, name.toLowerCase()).lastInsertRowid;
  const street = cat('Street');
  const seascape = cat('Seascape');
  const night = cat('Night');
  const add = (owner, title, caption, main, extra = [], created = '2026-01-01 00:00:00') => {
    const id = t.db.prepare(`INSERT INTO photos (owner_id, title, caption, main_category_id, display_key, thumb_key, width, height, bytes, public_ack_at, created_at)
      VALUES (?, ?, ?, ?, 'photos/x.webp', 'photos/x-t.webp', 1600, 1067, 1, datetime('now'), ?)`).run(owner, title, caption, main, created).lastInsertRowid;
    [main, ...extra].forEach((c) => t.db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)').run(id, c));
  };
  const anaId = userId('ana');
  add(anaId, 'Colon Street rain', 'Jeepneys after the storm', street, [night], '2026-03-01 10:00:00');
  add(anaId, 'Moalboal dawn', 'Sardine run at first light', seascape, [], '2026-02-01 10:00:00');
  add(anaId, 'Carbon market', null, street, [], '2026-01-01 10:00:00');
  add(userId('ben'), 'Ben harbour', 'Ben only', seascape);
});
test.after(async () => { await t.close(); });

function userId(username) { return t.db.prepare('SELECT id FROM users WHERE username = ?').pluck().get(username); }
async function member(username) {
  const { code } = createAccessCode(t.db, { purpose: 'invite', role: 'member', days: 1 });
  const c = t.client();
  await c.get('/join');
  await c.post('/join', { code });
  await c.get('/join/account');
  await c.post('/join/account', { display_name: `${username} person`, username, password: 'a-long-password', password_confirm: 'a-long-password' });
  return c;
}

// Titles of the photo cards shown (not hidden), in page order.
const shownTitles = (html) => [...html.matchAll(/<article class="my-photo[^"]*" id="photo-\d+" ( ?hidden)?[\s\S]*?<h3>([^<]+)<\/h3>/g)]
  .filter((m) => !m[1]).map((m) => m[2]);

test('all of a member’s own photos are listed, newest first, never anyone else’s', async () => {
  const page = await ana.get('/account/photos');
  assert.deepEqual(shownTitles(page.text), ['Colon Street rain', 'Moalboal dawn', 'Carbon market']);
  assert.doesNotMatch(page.text, /Ben harbour/);
  assert.match(page.text, /3 photos/);
});

test('search matches title, caption or category; every word must match', async () => {
  assert.deepEqual(shownTitles((await ana.get('/account/photos?q=sardine')).text), ['Moalboal dawn'], 'caption');
  assert.deepEqual(shownTitles((await ana.get('/account/photos?q=night')).text), ['Colon Street rain'], 'extra category');
  assert.deepEqual(shownTitles((await ana.get('/account/photos?q=STREET')).text), ['Colon Street rain', 'Carbon market'], 'title or category, any case');
  assert.deepEqual(shownTitles((await ana.get('/account/photos?q=street+rain')).text), ['Colon Street rain']);
  const none = await ana.get('/account/photos?q=volcano');
  assert.deepEqual(shownTitles(none.text), []);
  assert.match(none.text, /Showing 0 of 3 photos/);
  assert.match(none.text, /data-photo-empty >/, 'the “no photos match” note is shown');
});

test('category filter and sort', async () => {
  const seascape = t.db.prepare("SELECT id FROM categories WHERE name = 'Seascape'").pluck().get();
  assert.deepEqual(shownTitles((await ana.get(`/account/photos?cat=${seascape}`)).text), ['Moalboal dawn']);
  assert.deepEqual(shownTitles((await ana.get('/account/photos?sort=title')).text), ['Carbon market', 'Colon Street rain', 'Moalboal dawn']);
  assert.deepEqual(shownTitles((await ana.get('/account/photos?sort=oldest')).text), ['Carbon market', 'Moalboal dawn', 'Colon Street rain']);
});

test('without the script, Edit opens the panel right under that photo, only for its owner', async () => {
  const id = t.db.prepare("SELECT id FROM photos WHERE title = 'Moalboal dawn'").pluck().get();
  const page = await ana.get(`/account/photos?edit=${id}`);
  assert.match(page.text, new RegExp(`id="photo-${id}"[\\s\\S]*?</article>\\s*<section class="panel edit-photo" id=edit`), 'panel follows the card in the grid');
  assert.match(page.text, /id=edit[\s\S]*?value="Moalboal dawn"/);
  const benTries = await ben.get(`/account/photos?edit=${id}`);
  assert.doesNotMatch(benTries.text, /id=edit/);
});

test('every card carries its details for the in-place editor', async () => {
  const page = await ana.get('/account/photos');
  assert.match(page.text, /data-edit="\{&#34;id&#34;:\d+,&#34;title&#34;:&#34;Colon Street rain&#34;/);
  assert.match(page.text, /<template data-edit-template>/);
});

test('after saving, the member returns to the same search, at the photo', async () => {
  const id = t.db.prepare("SELECT id FROM photos WHERE title = 'Colon Street rain'").pluck().get();
  const night = t.db.prepare("SELECT id FROM categories WHERE name = 'Street'").pluck().get();
  await ana.get('/account/photos');
  const r = await ana.post(`/account/photos/${id}`, { title: 'Colon Street, rain', main_category_id: String(night), caption: 'x', back: '?q=street&sort=title&evil=1' });
  assert.equal(r.status, 302);
  assert.equal(r.location, `/account/photos?q=street&sort=title#photo-${id}`);
  const odd = await ana.post(`/account/photos/${id}`, { title: 'Colon Street, rain', main_category_id: String(night), back: 'https://evil.example/' });
  assert.equal(odd.location, `/account/photos#photo-${id}`);
});
