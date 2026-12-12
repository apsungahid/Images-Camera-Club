const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { requireAdmin, acceptUpload } = require('../lib/security');
const { createAccessCode } = require('../lib/codes');
const { uniqueSlug } = require('../lib/categories');
const { removeFiles, processPostImage, ImageError } = require('../lib/images');
const { PAGES, FORMAT_HELP, pageContent, savePageContent } = require('../lib/content');

const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Please enter a valid date and time.');

const announcementSchema = z.object({
  title: z.string().trim().min(3, 'Please enter a title.').max(160),
  body: z.string().trim().min(1, 'Please write the announcement.').max(20000),
  visibility: z.enum(['public', 'members']),
  pinned: z.literal('1').optional(),
});

const eventSchema = z.object({
  title: z.string().trim().min(3, 'Please enter a title.').max(160),
  description: z.string().trim().max(5000).optional().default(''),
  location: z.string().trim().max(200).optional().default(''),
  kind: z.enum(['activity', 'photowalk', 'workshop', 'meeting', 'contest', 'exhibit']),
  starts_at: localDateTime,
  ends_at: z.union([localDateTime, z.literal('')]).optional().default(''),
  visibility: z.enum(['public', 'members']),
}).refine((d) => !d.ends_at || d.ends_at >= d.starts_at, { message: 'The end must be after the start.' });

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Category name: at least 2 characters.').max(60, 'Category name: at most 60 characters.'),
  description: z.string().trim().max(300, 'Description: at most 300 characters.').optional().default(''),
});

const inviteSchema = z.object({
  for_name: z.string().trim().max(80).optional().default(''),
  role: z.enum(['member', 'admin']),
  days: z.coerce.number().int().min(1).max(60),
});

module.exports = function adminRoutes({ db, config }) {
  const router = express.Router();
  router.use(requireAdmin);

  const id = (req) => Number(req.params.id);
  const back = (res, to) => res.redirect(`/admin${to}`);
  const fail = (req, res, to, result) => { req.flash('error', result.error.issues[0].message); back(res, to); };

  router.get('/', (req, res) => {
    const count = (sql) => db.prepare(sql).pluck().get();
    res.render('admin/dashboard', {
      title: 'Administration',
      counts: {
        members: count("SELECT COUNT(*) FROM users WHERE status = 'active'"),
        invites: count("SELECT COUNT(*) FROM access_codes WHERE purpose = 'invite' AND used_at IS NULL AND revoked_at IS NULL AND expires_at > datetime('now')"),
        announcements: count('SELECT COUNT(*) FROM announcements'),
        events: count("SELECT COUNT(*) FROM events WHERE starts_at >= strftime('%Y-%m-%dT%H:%M', 'now', '+8 hours')"),
        photos: count('SELECT COUNT(*) FROM photos'),
        categories: count('SELECT COUNT(*) FROM categories'),
      },
    });
  });

  // ---- Invite codes
  router.get('/invites', (req, res) => {
    const invites = db.prepare(`
      SELECT c.*, u.display_name AS used_by_name, a.display_name AS created_by_name,
        CASE WHEN c.used_at IS NOT NULL THEN 'used' WHEN c.revoked_at IS NOT NULL THEN 'revoked'
             WHEN c.expires_at <= datetime('now') THEN 'expired' ELSE 'open' END AS state
      FROM access_codes c LEFT JOIN users u ON u.id = c.used_by LEFT JOIN users a ON a.id = c.created_by
      WHERE c.purpose = 'invite' ORDER BY c.created_at DESC, c.id DESC LIMIT 200`).all();
    const newCode = req.session.newCode || null;
    delete req.session.newCode;
    res.render('admin/invites', { title: 'Invite codes', invites, newCode });
  });

  router.post('/invites', (req, res) => {
    const parsed = inviteSchema.safeParse(req.body);
    if (!parsed.success) return fail(req, res, '/invites', parsed);
    const { code, expiresAt } = createAccessCode(db, {
      purpose: 'invite', role: parsed.data.role, forName: parsed.data.for_name || null, createdBy: req.user.id, days: parsed.data.days,
    });
    // Shown once: only the hash is stored.
    req.session.newCode = { code, forName: parsed.data.for_name, role: parsed.data.role, expiresAt: expiresAt.toISOString() };
    return back(res, '/invites');
  });

  router.post('/invites/:id/revoke', (req, res) => {
    db.prepare("UPDATE access_codes SET revoked_at = datetime('now') WHERE id = ? AND purpose = 'invite' AND used_at IS NULL").run(id(req));
    req.flash('success', 'The invite code has been revoked.');
    back(res, '/invites');
  });

  // Members and membership years: see admin-members.js

  // ---- Page text
  router.get('/pages', (req, res) => {
    const edited = db.prepare('SELECT page, COUNT(*) AS n, MAX(updated_at) AS updated_at FROM page_content GROUP BY page').all();
    const pages = Object.entries(PAGES).map(([key, p]) => ({ key, ...p, edited: edited.find((e) => e.page === key) }));
    res.render('admin/pages', { title: 'Page text', pages });
  });

  router.get('/pages/:page', (req, res, next) => {
    const page = PAGES[req.params.page];
    if (!page || !Object.hasOwn(PAGES, req.params.page)) return next();
    return res.render('admin/page-edit', {
      title: `Edit: ${page.name}`, pageKey: req.params.page, page, values: pageContent(db, req.params.page), formatHelp: FORMAT_HELP,
    });
  });

  router.post('/pages/:page', (req, res, next) => {
    if (!Object.hasOwn(PAGES, req.params.page)) return next();
    savePageContent(db, req.params.page, req.body, req.user.id);
    req.flash('success', `${PAGES[req.params.page].name} has been saved. It is live now.`);
    return back(res, `/pages/${req.params.page}`);
  });

  // Contests & forms (ported from StickyForms): see admin-forms.js

  // ---- Announcements and activities: each may have one picture, shown beside the entry.
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 20 } });
  const withImage = (to) => acceptUpload(upload, 'image', (req, res, message) => {
    req.flash('error', message.replace('25 MB', '15 MB'));
    res.redirect(`/admin${to(req)}`);
  });

  // Saves the entry with its picture: a new upload replaces the old one, or the old one is
  // removed when asked. On a problem, nothing is saved and the form is shown again as typed.
  async function savePost(req, res, { table, schema, current, columns, render }) {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return render(400, parsed.error.issues[0].message);
    let newKey = null;
    if (req.file) {
      try {
        newKey = await processPostImage(req.file.buffer, { uploadsDir: config.uploadsDir });
      } catch (e) {
        if (e instanceof ImageError) return render(400, e.message);
        throw e;
      }
    }
    const oldKey = current?.image_key || null;
    const imageKey = newKey || (req.body.remove_image === '1' ? null : oldKey);
    const values = { ...columns(parsed.data), image_key: imageKey };
    const names = Object.keys(values);
    let rowId;
    if (current) {
      db.prepare(`UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(values), current.id);
      rowId = current.id;
    } else {
      rowId = db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(values)).lastInsertRowid;
    }
    if (oldKey && oldKey !== imageKey) removeFiles(config.uploadsDir, [oldKey]);
    return rowId;
  }

  const findAnnouncement = (req) => db.prepare('SELECT * FROM announcements WHERE id = ?').get(id(req));
  const announcementColumns = (d) => ({ title: d.title, body: d.body, visibility: d.visibility, pinned: d.pinned ? 1 : 0 });
  const listAnnouncements = (req, res, status = 200, error = null, values = null) => {
    const items = db.prepare('SELECT * FROM announcements ORDER BY pinned DESC, published_at DESC').all();
    res.status(status).render('admin/announcements', { title: 'Announcements', items, error, values });
  };

  router.get('/announcements', (req, res) => listAnnouncements(req, res));

  router.post('/announcements', withImage(() => '/announcements'), async (req, res, next) => {
    try {
      const saved = await savePost(req, res, {
        table: 'announcements', schema: announcementSchema,
        columns: (d) => ({ ...announcementColumns(d), author_id: req.user.id }),
        render: (status, error) => listAnnouncements(req, res, status, error, req.body),
      });
      if (!saved) return undefined;
      req.flash('success', 'The announcement has been published.');
      return back(res, '/announcements');
    } catch (e) { return next(e); }
  });

  router.get('/announcements/:id', (req, res, next) => {
    const item = findAnnouncement(req);
    if (!item) return next();
    return res.render('admin/announcement-edit', { title: `Edit: ${item.title}`, item, values: item, error: null });
  });

  router.post('/announcements/:id', withImage((req) => `/announcements/${id(req)}`), async (req, res, next) => {
    const item = findAnnouncement(req);
    if (!item) return next();
    try {
      const saved = await savePost(req, res, {
        table: 'announcements', schema: announcementSchema, current: item,
        columns: (d) => ({ ...announcementColumns(d), updated_at: new Date().toISOString().slice(0, 19).replace('T', ' ') }),
        render: (status, error) => res.status(status).render('admin/announcement-edit', { title: `Edit: ${item.title}`, item, values: { ...item, ...req.body, pinned: req.body.pinned === '1' }, error }),
      });
      if (!saved) return undefined;
      req.flash('success', 'The announcement has been saved.');
      return back(res, '/announcements');
    } catch (e) { return next(e); }
  });

  router.post('/announcements/:id/delete', (req, res) => {
    const item = findAnnouncement(req);
    if (item) {
      db.prepare('DELETE FROM announcements WHERE id = ?').run(item.id);
      removeFiles(config.uploadsDir, [item.image_key]);
      req.flash('success', 'The announcement has been deleted.');
    }
    back(res, '/announcements');
  });

  // ---- Gallery categories
  router.get('/categories', (req, res) => {
    const items = db.prepare(`
      SELECT c.*,
        (SELECT COUNT(*) FROM photo_categories pc WHERE pc.category_id = c.id) AS photo_count,
        (SELECT COUNT(*) FROM photos p WHERE p.main_category_id = c.id) AS main_count
      FROM categories c ORDER BY c.name COLLATE NOCASE`).all();
    res.render('admin/categories', { title: 'Gallery categories', items, editId: Number(req.query.edit) || null });
  });

  router.post('/categories', (req, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) return fail(req, res, '/categories', parsed);
    const { name, description } = parsed.data;
    if (db.prepare('SELECT 1 FROM categories WHERE name = ?').get(name)) {
      req.flash('error', `There is already a category named “${name}”.`);
      return back(res, '/categories');
    }
    db.prepare('INSERT INTO categories (name, slug, description) VALUES (?, ?, ?)').run(name, uniqueSlug(db, name), description || null);
    req.flash('success', `Category “${name}” added. Its gallery appears once it has a photo.`);
    return back(res, '/categories');
  });

  router.post('/categories/:id', (req, res) => {
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) return fail(req, res, `/categories?edit=${id(req)}`, parsed);
    const { name, description } = parsed.data;
    if (db.prepare('SELECT 1 FROM categories WHERE name = ? AND id != ?').get(name, id(req))) {
      req.flash('error', `There is already a category named “${name}”.`);
      return back(res, `/categories?edit=${id(req)}`);
    }
    db.prepare('UPDATE categories SET name = ?, slug = ?, description = ? WHERE id = ?')
      .run(name, uniqueSlug(db, name, id(req)), description || null, id(req));
    req.flash('success', 'The category has been saved.');
    return back(res, '/categories');
  });

  router.post('/categories/:id/delete', (req, res) => {
    const used = db.prepare('SELECT COUNT(*) FROM photos WHERE main_category_id = ?').pluck().get(id(req));
    if (used) {
      req.flash('error', `This category is the main category of ${used} photo${used === 1 ? '' : 's'}. Those photos need another main category before it can be deleted.`);
      return back(res, '/categories');
    }
    db.prepare('DELETE FROM categories WHERE id = ?').run(id(req));
    req.flash('success', 'The category has been deleted.');
    return back(res, '/categories');
  });

  // ---- Photos (moderation)
  router.get('/photos', (req, res) => {
    const items = db.prepare(`
      SELECT p.id, p.title, p.thumb_key, p.featured, p.bytes, p.created_at, u.display_name AS photographer, c.name AS main_category
      FROM photos p JOIN users u ON u.id = p.owner_id JOIN categories c ON c.id = p.main_category_id
      ORDER BY p.created_at DESC, p.id DESC LIMIT 500`).all();
    const totals = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(bytes), 0) AS bytes FROM photos').get();
    res.render('admin/photos', { title: 'Photos', items, totals });
  });

  router.post('/photos/:id/feature', (req, res) => {
    db.prepare('UPDATE photos SET featured = 1 - featured WHERE id = ?').run(id(req));
    back(res, '/photos');
  });

  router.post('/photos/:id/delete', (req, res) => {
    const photo = db.prepare('SELECT display_key, thumb_key FROM photos WHERE id = ?').get(id(req));
    if (photo) {
      db.prepare('DELETE FROM photos WHERE id = ?').run(id(req));
      removeFiles(config.uploadsDir, [photo.display_key, photo.thumb_key]);
      req.flash('success', 'The photo has been removed from the gallery.');
    }
    back(res, '/photos');
  });

  // ---- Activities / events
  const findEvent = (req) => db.prepare('SELECT * FROM events WHERE id = ?').get(id(req));
  const eventColumns = (d) => ({
    title: d.title, description: d.description || null, location: d.location || null, kind: d.kind,
    starts_at: d.starts_at, ends_at: d.ends_at || null, visibility: d.visibility,
  });
  const listEvents = (req, res, status = 200, error = null, values = null) => {
    const items = db.prepare('SELECT * FROM events ORDER BY starts_at DESC').all();
    res.status(status).render('admin/events', { title: 'Activities', items, error, values });
  };

  router.get('/events', (req, res) => listEvents(req, res));

  router.post('/events', withImage(() => '/events'), async (req, res, next) => {
    try {
      const saved = await savePost(req, res, {
        table: 'events', schema: eventSchema,
        columns: (d) => ({ ...eventColumns(d), created_by: req.user.id }),
        render: (status, error) => listEvents(req, res, status, error, req.body),
      });
      if (!saved) return undefined;
      req.flash('success', 'The activity has been added to the schedule.');
      return back(res, '/events');
    } catch (e) { return next(e); }
  });

  router.get('/events/:id', (req, res, next) => {
    const item = findEvent(req);
    if (!item) return next();
    return res.render('admin/event-edit', { title: `Edit: ${item.title}`, item, values: item, error: null });
  });

  router.post('/events/:id', withImage((req) => `/events/${id(req)}`), async (req, res, next) => {
    const item = findEvent(req);
    if (!item) return next();
    try {
      const saved = await savePost(req, res, {
        table: 'events', schema: eventSchema, current: item, columns: eventColumns,
        render: (status, error) => res.status(status).render('admin/event-edit', { title: `Edit: ${item.title}`, item, values: { ...item, ...req.body }, error }),
      });
      if (!saved) return undefined;
      req.flash('success', 'The activity has been saved.');
      return back(res, '/events');
    } catch (e) { return next(e); }
  });

  router.post('/events/:id/delete', (req, res) => {
    const item = findEvent(req);
    if (item) {
      db.prepare('DELETE FROM events WHERE id = ?').run(item.id);
      removeFiles(config.uploadsDir, [item.image_key]);
      req.flash('success', 'The activity has been deleted.');
    }
    back(res, '/events');
  });

  return router;
};
