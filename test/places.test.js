const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestApp } = require('./helpers');
const { createAccessCode } = require('../src/lib/codes');
const { parsePlace, placeLabel } = require('../src/lib/places');

let t;
let ana;
let photoId;
test.before(async () => {
  t = await startTestApp({ maptilerKey: 'test-key', maptilerStyle: 'dataviz-light' });
  const { code } = createAccessCode(t.db, { purpose: 'invite', role: 'member', days: 1 });
  ana = t.client();
  await ana.get('/join');
  await ana.post('/join', { code });
  await ana.get('/join/account');
  await ana.post('/join/account', { display_name: 'Ana Reyes', username: 'ana', password: 'a-long-password', password_confirm: 'a-long-password' });
  const cat = t.db.prepare("INSERT INTO categories (name, slug) VALUES ('Landscape', 'landscape')").run().lastInsertRowid;
  const owner = t.db.prepare("SELECT id FROM users WHERE username = 'ana'").pluck().get();
  photoId = t.db.prepare(`INSERT INTO photos (owner_id, title, main_category_id, display_key, thumb_key, width, height, bytes, public_ack_at)
    VALUES (?, 'Osmeña Peak sunrise', ?, 'photos/a.webp', 'photos/a-t.webp', 1600, 1067, 1, datetime('now'))`).run(owner, cat).lastInsertRowid;
  t.db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)').run(photoId, cat);
});
test.after(async () => { await t.close(); });

const PEAK = { place_name: 'Osmeña Peak, Dalaguete, Cebu', place_town: 'Dalaguete, Cebu', place_country: 'Philippines', place_lat: '9.81234567', place_lng: '123.54321987' };

test('“town only” keeps just the town and a point about 5 km wide; “exact” keeps the spot', () => {
  assert.deepEqual(parsePlace({ ...PEAK }).place, { name: 'Dalaguete, Cebu', town: 'Dalaguete, Cebu', country: 'Philippines', lat: 9.8, lng: 123.55, precision: 'town' });
  assert.deepEqual(parsePlace({ ...PEAK, place_precision: 'exact' }).place,
    { name: 'Osmeña Peak, Dalaguete, Cebu', town: 'Dalaguete, Cebu', country: 'Philippines', lat: 9.81235, lng: 123.54322, precision: 'exact' });
  assert.deepEqual(parsePlace({}), { place: null }, 'no location is fine');
  assert.match(parsePlace({ place_name: 'Somewhere', place_lat: 'x', place_lng: '1' }).error, /suggestions/);
  assert.match(parsePlace({ place_name: 'Somewhere', place_lat: '95', place_lng: '1' }).error, /suggestions/);
  assert.equal(placeLabel({ place_name: 'Shibuya, Tokyo', place_country: 'Japan' }), 'Shibuya, Tokyo, Japan');
  assert.equal(placeLabel({ place_name: 'Dalaguete, Cebu', place_country: 'Philippines' }), 'Dalaguete, Cebu');
});

test('members tag a location when editing; it can be searched and removed', async () => {
  await ana.get('/account/photos');
  const r = await ana.post(`/account/photos/${photoId}`, { title: 'Osmeña Peak sunrise', main_category_id: '1', place_form: '1', ...PEAK, place_precision: 'exact' });
  assert.equal(r.status, 302);
  const row = t.db.prepare('SELECT place_name, place_town, place_lat, place_precision FROM photos WHERE id = ?').get(photoId);
  assert.deepEqual(row, { place_name: 'Osmeña Peak, Dalaguete, Cebu', place_town: 'Dalaguete, Cebu', place_lat: 9.81235, place_precision: 'exact' });

  const page = await ana.get('/account/photos?q=dalaguete');
  assert.match(page.text, /Showing 1 of 1|1 photo/);
  assert.match(page.text, /class="my-photo-place small">.*Osmeña Peak, Dalaguete, Cebu/s);
  assert.match(page.text, /data-place-field data-key="test-key"/, 'the search field is on the page');

  // Switching to town only, without searching again, keeps only the town.
  await ana.post(`/account/photos/${photoId}`, { title: 'Osmeña Peak sunrise', main_category_id: '1', place_form: '1', ...PEAK, place_precision: 'town' });
  assert.equal(t.db.prepare('SELECT place_name FROM photos WHERE id = ?').pluck().get(photoId), 'Dalaguete, Cebu');

  // A form without the location field leaves it alone; an empty one removes it.
  await ana.post(`/account/photos/${photoId}`, { title: 'Osmeña Peak sunrise', main_category_id: '1' });
  assert.equal(t.db.prepare('SELECT place_name FROM photos WHERE id = ?').pluck().get(photoId), 'Dalaguete, Cebu');
  await ana.post(`/account/photos/${photoId}`, { title: 'Osmeña Peak sunrise', main_category_id: '1', place_form: '1', place_name: '' });
  assert.equal(t.db.prepare('SELECT place_name FROM photos WHERE id = ?').pluck().get(photoId), null);
});

test('the About page map lists tagged photos only, with the town point for “town only”', async () => {
  const guest = t.client();
  let about = await guest.get('/about');
  assert.doesNotMatch(about.text, /data-photo-map/, 'no map while no photo has a location');

  await ana.get('/account/photos');
  await ana.post(`/account/photos/${photoId}`, { title: 'Osmeña Peak sunrise', main_category_id: '1', place_form: '1', ...PEAK });
  about = await guest.get('/about');
  assert.match(about.text, /data-photo-map data-key="test-key" data-style="dataviz-light"/);
  const json = JSON.parse((await guest.get('/about/map.json')).text);
  assert.equal(json.photos.length, 1);
  assert.deepEqual({ ...json.photos[0], id: 0 }, {
    id: 0, title: 'Osmeña Peak sunrise', by: 'Ana Reyes', caption: '', place: 'Dalaguete, Cebu', exposure: '',
    thumb: '/media/photos/a-t.webp', src: '/media/photos/a.webp', lat: 9.8, lng: 123.55,
  });
});

test('without a MapTiler key there is no location field and no map', async () => {
  const plain = await startTestApp();
  try {
    const about = await plain.client().get('/about');
    assert.doesNotMatch(about.text, /data-photo-map/);
  } finally { await plain.close(); }
});
