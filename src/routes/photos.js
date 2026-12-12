const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { requireMember, acceptUpload } = require('../lib/security');
const { allCategories } = require('../lib/categories');
const { processUpload, removeFiles, ImageError } = require('../lib/images');
const site = require('../site');
const { parseAperture, parseShutter, parseIso, exposureLine } = require('../lib/exposure');
const { parsePlace, placeValues, placeLabel } = require('../lib/places');

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const toIds = (v) => [].concat(v ?? []).map(Number).filter((n) => Number.isInteger(n) && n > 0);

const detailsSchema = z.object({
  title: z.string().trim().min(2, 'Please give the photo a title.').max(120, 'Title: at most 120 characters.'),
  caption: z.string().trim().max(1000, 'Caption: at most 1000 characters.').optional().default(''),
  main_category_id: z.coerce.number({ message: 'Please choose a main category.' }).int().positive('Please choose a main category.'),
});

// A member's own photos: upload (with resizing), edit details and categories, delete.
// This becomes part of the member portfolio later.
module.exports = function photoRoutes({ db, config }) {
  const router = express.Router();
  router.use('/account/photos', requireMember);

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 40 } });
  const countFor = (userId) => db.prepare('SELECT COUNT(*) FROM photos WHERE owner_id = ?').pluck().get(userId);

  // Checks the categories exist, and always includes the main one.
  function resolveCategories(mainId, extra) {
    const valid = new Set(db.prepare('SELECT id FROM categories').pluck().all());
    if (!valid.has(mainId)) return null;
    return [...new Set([mainId, ...extra.filter((id) => valid.has(id))])];
  }

  function setCategories(photoId, ids) {
    db.prepare('DELETE FROM photo_categories WHERE photo_id = ?').run(photoId);
    const add = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
    for (const id of ids) add.run(photoId, id);
  }

  // Search: every word must appear in the title, caption or one of the photo's categories.
  const words = (q) => String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
  const SORTS = {
    newest: (a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id,
    oldest: (a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id,
    title: (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
  };

  const searchQuery = ({ q, cat, sort }) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (cat) params.set('cat', String(cat));
    if (sort && sort !== 'newest') params.set('sort', sort);
    return params.toString();
  };
  // Where to return after saving: the list with the same search, at the photo.
  const backQueryOf = (req) => {
    const raw = String(req.body.back || '');
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : '');
    const sort = params.get('sort');
    return searchQuery({ q: (params.get('q') || '').slice(0, 100), cat: Number(params.get('cat')) || null, sort: Object.hasOwn(SORTS, sort) ? sort : null });
  };
  const backTo = (req, photoId) => {
    const query = backQueryOf(req);
    return `/account/photos${query ? `?${query}` : ''}#photo-${photoId}`;
  };

  function renderPage(req, res, { status = 200, error = null, values = {} } = {}) {
    const categories = allCategories(db);
    const nameOf = new Map(categories.map((c) => [c.id, c.name]));
    const all = db.prepare(`
      SELECT p.*, (SELECT GROUP_CONCAT(pc.category_id) FROM photo_categories pc WHERE pc.photo_id = p.id) AS category_ids
      FROM photos p WHERE p.owner_id = ?`).all(req.user.id)
      .map((p) => {
        const categoryIds = String(p.category_ids || '').split(',').map(Number).filter(Boolean);
        // Main category first, then the others alphabetically.
        const cats = [p.main_category_id, ...categoryIds.filter((id) => id !== p.main_category_id)
          .sort((x, y) => String(nameOf.get(x)).localeCompare(String(nameOf.get(y))))].filter((id) => nameOf.has(id));
        return {
          ...p,
          categoryIds,
          categoryNames: cats.map((id) => nameOf.get(id)),
          exposure: exposureLine({ ...p, show_exif: 1 }),
          place: placeLabel(p),
          searchText: [p.title, p.caption || '', placeLabel(p), ...cats.map((id) => nameOf.get(id))].join(' ').toLowerCase(),
        };
      });

    const q = String(req.query.q || '').trim().slice(0, 100);
    const cat = Number(req.query.cat) || null;
    const sort = Object.hasOwn(SORTS, req.query.sort) ? req.query.sort : 'newest';
    const want = words(q);
    // Every photo is sent; those that do not match are hidden, so the search can widen as you type.
    const photos = all
      .map((p) => ({ ...p, match: want.every((w) => p.searchText.includes(w)) && (!cat || p.categoryIds.includes(cat)) }))
      .sort(SORTS[sort]);
    const editId = Number(req.query.edit) || null;

    res.status(status).render('pages/my-photos', {
      title: 'Your photos',
      photos,
      shown: photos.filter((p) => p.match).length,
      total: all.length,
      editing: editId ? all.find((p) => p.id === editId) || null : null,
      categories,
      usedCategories: categories.filter((c) => all.some((p) => p.categoryIds.includes(c.id))),
      search: { q, cat, sort },
      // The search to come back to after editing, e.g. '?q=street&sort=title'.
      backQuery: searchQuery({ q, cat, sort }),
      back: searchQuery({ q, cat, sort }) ? `?${searchQuery({ q, cat, sort })}` : '',
      limit: config.photoLimit,
      watermark: config.watermark,
      maptilerKey: config.maptilerKey,
      error,
      values,
    });
  }

  router.get('/account/photos', (req, res) => renderPage(req, res));

  router.post('/account/photos',
    acceptUpload(upload, 'photo', (req, res, message) => {
      // The form was not read, so only the message can be shown.
      req.flash('error', message);
      res.redirect('/account/photos');
    }),
    async (req, res, next) => {
      const values = { ...req.body, categories: toIds(req.body.categories) };
      const fail = (error) => renderPage(req, res, { status: 400, error, values });
      try {
        if (countFor(req.user.id) >= config.photoLimit) {
          return fail(`You have reached the limit of ${config.photoLimit} photos. Delete one to upload another.`);
        }
        if (!req.file) return fail('Please choose a photo to upload.');
        if (req.body.public_ack !== '1') {
          return fail('Please confirm that you understand the photo will be publicly viewable.');
        }
        const parsed = detailsSchema.safeParse(req.body);
        if (!parsed.success) return fail(parsed.error.issues[0].message);
        const categoryIds = resolveCategories(parsed.data.main_category_id, values.categories);
        if (!categoryIds) return fail('Please choose a main category.');
        const where = parsePlace(req.body);
        if (where.error) return fail(where.error);

        const owner = db.prepare('SELECT display_name FROM users WHERE id = ?').get(req.user.id);
        let image;
        try {
          image = await processUpload(req.file.buffer, {
            uploadsDir: config.uploadsDir,
            credit: `© ${owner.display_name} · ${site.name}`,
            watermark: config.watermark,
          });
        } catch (e) {
          if (e instanceof ImageError) return fail(e.message);
          throw e;
        } finally {
          req.file.buffer = null; // let the original go as soon as possible
        }

        try {
          db.transaction(() => {
            // Checked again here in case two uploads finished at the same time.
            if (countFor(req.user.id) >= config.photoLimit) throw new ImageError(`You have reached the limit of ${config.photoLimit} photos.`);
            const r = db.prepare(`INSERT INTO photos (owner_id, title, caption, main_category_id, display_key, thumb_key, width, height, bytes,
                                    aperture, exposure_time, iso, show_exif, place_name, place_town, place_country, place_lat, place_lng, place_precision, public_ack_at)
                                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`)
              .run(req.user.id, parsed.data.title, parsed.data.caption || null, parsed.data.main_category_id,
                image.displayKey, image.thumbKey, image.width, image.height, image.bytes,
                image.aperture, image.exposureTime, image.iso, req.body.show_exif === '1' ? 1 : 0, ...placeValues(where.place));
            setCategories(r.lastInsertRowid, categoryIds);
          })();
        } catch (e) {
          removeFiles(config.uploadsDir, [image.displayKey, image.thumbKey]);
          if (e instanceof ImageError) return fail(e.message);
          throw e;
        }

        const found = image.aperture || image.exposureTime || image.iso;
        const cameraNote = req.body.show_exif === '1' && !found
          ? ' No camera details were found in the file; you can add them with Edit.'
          : '';
        req.flash('success', `“${parsed.data.title}” is now in the gallery. Remember: it is publicly viewable by anyone visiting the site.${cameraNote}`);
        return res.redirect('/account/photos');
      } catch (e) { return next(e); }
    });

  router.post('/account/photos/:id', (req, res) => {
    const photo = db.prepare('SELECT id FROM photos WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
    if (!photo) return res.redirect('/account/photos');
    const parsed = detailsSchema.safeParse(req.body);
    const ids = parsed.success && resolveCategories(parsed.data.main_category_id, toIds(req.body.categories));
    const aperture = parseAperture(req.body.aperture);
    const shutter = parseShutter(req.body.exposure_time);
    const iso = parseIso(req.body.iso);
    // The location is changed only when the form has the location field (it always does on this site).
    const where = req.body.place_form === '1' ? parsePlace(req.body) : null;
    const error = (!parsed.success && parsed.error.issues[0].message) || (!ids && 'Please choose a main category.')
      || aperture.error || shutter.error || iso.error || where?.error;
    if (error) {
      req.flash('error', error);
      return res.redirect(`/account/photos?${backQueryOf(req) ? `${backQueryOf(req)}&` : ''}edit=${photo.id}#edit`);
    }
    db.transaction(() => {
      db.prepare(`UPDATE photos SET title = ?, caption = ?, main_category_id = ?, aperture = ?, exposure_time = ?, iso = ?, show_exif = ?
                  WHERE id = ?`)
        .run(parsed.data.title, parsed.data.caption || null, parsed.data.main_category_id,
          aperture.value, shutter.value, iso.value, req.body.show_exif === '1' ? 1 : 0, photo.id);
      if (where) {
        db.prepare('UPDATE photos SET place_name = ?, place_town = ?, place_country = ?, place_lat = ?, place_lng = ?, place_precision = ? WHERE id = ?')
          .run(...placeValues(where.place), photo.id);
      }
      setCategories(photo.id, ids);
    })();
    req.flash('success', 'The photo has been updated.');
    return res.redirect(backTo(req, photo.id));
  });

  router.post('/account/photos/:id/delete', (req, res) => {
    const photo = db.prepare('SELECT id, title, display_key, thumb_key FROM photos WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
    if (photo) {
      db.prepare('DELETE FROM photos WHERE id = ?').run(photo.id);
      removeFiles(config.uploadsDir, [photo.display_key, photo.thumb_key]);
      req.flash('success', `“${photo.title}” has been deleted.`);
    }
    res.redirect('/account/photos');
  });

  return router;
};
