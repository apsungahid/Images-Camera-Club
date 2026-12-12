const express = require('express');
const multer = require('multer');
const { z } = require('zod');
const { requireAdmin, acceptUpload } = require('../lib/security');
const { processLogo, removeFiles, ImageError } = require('../lib/images');
const { normalizeLink } = require('../lib/member-profile');

const partnerSchema = z.object({
  name: z.string().trim().min(2, 'Please enter the partner’s or sponsor’s name.').max(100, 'Name: at most 100 characters.'),
  kind: z.enum(['sponsor', 'partner']),
  url: z.string().trim().max(300, 'Link: at most 300 characters.').optional().default(''),
  visible: z.literal('1').optional(),
});

// Partners and sponsors on the homepage: name, logo and a link to their website or social page.
module.exports = function adminPartnerRoutes({ db, config }) {
  const router = express.Router();
  router.use(requireAdmin);

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 10 } });
  const withLogo = (to) => acceptUpload(upload, 'logo', (req, res, message) => {
    req.flash('error', message.replace('a photo under 25 MB', 'a logo under 10 MB'));
    res.redirect(to(req));
  });

  const id = (req) => Number(req.params.id);
  const find = (req) => db.prepare('SELECT * FROM partners WHERE id = ?').get(id(req));
  const all = () => db.prepare("SELECT * FROM partners ORDER BY kind = 'partner', position, id").all();

  const list = (req, res, status = 200, error = null, values = null) => res.status(status)
    .render('admin/partners', { title: 'Partners & sponsors', items: all(), error, values });
  const edit = (req, res, item, status = 200, error = null, values = null) => res.status(status)
    .render('admin/partner-edit', { title: `Edit: ${item.name}`, item, error, values: values || { ...item, visible: item.visible ? '1' : '' } });

  // Validates the form and the logo. Returns { data, logoKey } or { error }.
  async function readForm(req, { needLogo }) {
    const parsed = partnerSchema.safeParse(req.body);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const d = parsed.data;
    let url = null;
    if (d.url) {
      const n = normalizeLink('website', d.url);
      if (n.error) return { error: 'Please enter the full web address of their website or social page, e.g. https://www.facebook.com/theirpage.' };
      url = n.url;
    }
    if (needLogo && !req.file) return { error: 'Please choose the logo to upload.' };
    let logoKey = null;
    if (req.file) {
      try {
        logoKey = await processLogo(req.file.buffer, { uploadsDir: config.uploadsDir });
      } catch (e) {
        if (e instanceof ImageError) return { error: e.message };
        throw e;
      }
    }
    return { data: { name: d.name, kind: d.kind, url, visible: d.visible ? 1 : 0 }, logoKey };
  }

  router.get('/partners', (req, res) => list(req, res));

  router.post('/partners', withLogo(() => '/admin/partners'), async (req, res, next) => {
    try {
      const f = await readForm(req, { needLogo: true });
      if (f.error) return list(req, res, 400, f.error, { ...req.body, visible: req.body.visible || '' });
      const d = f.data;
      const position = db.prepare('SELECT COALESCE(MAX(position), 0) + 1 FROM partners WHERE kind = ?').pluck().get(d.kind);
      db.prepare('INSERT INTO partners (name, kind, url, logo_key, position, visible) VALUES (?, ?, ?, ?, ?, ?)')
        .run(d.name, d.kind, d.url, f.logoKey, position, d.visible);
      req.flash('success', `${d.name} has been added${d.visible ? ' to the homepage' : ' (hidden for now)'}.`);
      return res.redirect('/admin/partners');
    } catch (e) { return next(e); }
  });

  router.get('/partners/:id', (req, res, next) => {
    const item = find(req);
    return item ? edit(req, res, item) : next();
  });

  router.post('/partners/:id', withLogo((req) => `/admin/partners/${id(req)}`), async (req, res, next) => {
    const item = find(req);
    if (!item) return next();
    try {
      const f = await readForm(req, { needLogo: false });
      if (f.error) return edit(req, res, item, 400, f.error, { ...req.body, visible: req.body.visible || '' });
      const d = f.data;
      const logoKey = f.logoKey || item.logo_key;
      // Moving to the other list puts it at the end there.
      const position = d.kind === item.kind ? item.position
        : db.prepare('SELECT COALESCE(MAX(position), 0) + 1 FROM partners WHERE kind = ?').pluck().get(d.kind);
      db.prepare('UPDATE partners SET name = ?, kind = ?, url = ?, logo_key = ?, visible = ?, position = ? WHERE id = ?')
        .run(d.name, d.kind, d.url, logoKey, d.visible, position, item.id);
      if (f.logoKey && item.logo_key) removeFiles(config.uploadsDir, [item.logo_key]);
      req.flash('success', `${d.name} has been saved.`);
      return res.redirect('/admin/partners');
    } catch (e) { return next(e); }
  });

  // Order on the homepage: swap with the neighbour in the same list.
  router.post('/partners/:id/move', (req, res) => {
    const item = find(req);
    const up = req.body.dir === 'up';
    if (item) {
      const other = db.prepare(`SELECT * FROM partners WHERE kind = ? AND (position ${up ? '<' : '>'} ? OR (position = ? AND id ${up ? '<' : '>'} ?))
        ORDER BY position ${up ? 'DESC' : 'ASC'}, id ${up ? 'DESC' : 'ASC'} LIMIT 1`).get(item.kind, item.position, item.position, item.id);
      if (other) {
        db.transaction(() => {
          // Renumber the list first so equal positions cannot get stuck.
          const rows = db.prepare('SELECT id FROM partners WHERE kind = ? ORDER BY position, id').pluck().all(item.kind);
          const i = rows.indexOf(item.id);
          const j = rows.indexOf(other.id);
          [rows[i], rows[j]] = [rows[j], rows[i]];
          rows.forEach((rowId, n) => db.prepare('UPDATE partners SET position = ? WHERE id = ?').run(n + 1, rowId));
        })();
      }
    }
    res.redirect('/admin/partners');
  });

  router.post('/partners/:id/visible', (req, res) => {
    const item = find(req);
    if (item) {
      db.prepare('UPDATE partners SET visible = ? WHERE id = ?').run(item.visible ? 0 : 1, item.id);
      req.flash('success', item.visible ? `${item.name} is now hidden from the homepage.` : `${item.name} is now shown on the homepage.`);
    }
    res.redirect('/admin/partners');
  });

  router.post('/partners/:id/delete', (req, res) => {
    const item = find(req);
    if (item) {
      db.prepare('DELETE FROM partners WHERE id = ?').run(item.id);
      removeFiles(config.uploadsDir, [item.logo_key]);
      req.flash('success', `${item.name} has been removed.`);
    }
    res.redirect('/admin/partners');
  });

  return router;
};
