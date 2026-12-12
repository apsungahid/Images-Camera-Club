const express = require('express');
const { requireMember } = require('../lib/security');
const { pageContent } = require('../lib/content');
const { nowLocal } = require('../lib/format');
const { formState } = require('../forms/service');

// The members-only portal: open contests and forms, members' schedule and news.
module.exports = function memberPortalRoutes({ db, config }) {
  const router = express.Router();

  // Published forms and surveys, open ones first. Search (title and description) and status filter
  // also work without the page script; with it, the list filters as you type.
  const STATUSES = ['all', 'open', 'closed'];
  function formsList(req) {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const status = STATUSES.includes(req.query.status) ? req.query.status : 'all';
    const want = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    const forms = db.prepare(`SELECT f.id, f.title, f.description, f.closes_at, f.locked_at, f.published,
        (SELECT COUNT(*) FROM form_submissions s WHERE s.form_id = f.id AND s.user_id = ?) AS my_count
        FROM forms f WHERE f.published = 1`).all(req.user.id)
      .map((f) => {
        const state = formState(f);
        const searchText = `${f.title} ${f.description || ''}`.toLowerCase();
        return { ...f, state, isOpen: state === 'open', searchText };
      })
      // Open first (soonest deadline first, then newest); then closed, most recent deadline first.
      .sort((a, b) => (b.isOpen - a.isOpen)
        || (a.isOpen ? (!a.closes_at - !b.closes_at) || String(a.closes_at).localeCompare(String(b.closes_at)) || b.id - a.id
          : String(b.closes_at || '').localeCompare(String(a.closes_at || '')) || b.id - a.id))
      .map((f) => ({
        ...f,
        match: want.every((w) => f.searchText.includes(w)) && (status === 'all' || (status === 'open') === f.isOpen),
      }));
    return { forms, formSearch: { q, status }, formsShown: forms.filter((f) => f.match).length };
  }

  router.get('/members', requireMember, (req, res) => {
    const events = db.prepare(`SELECT * FROM events WHERE COALESCE(ends_at, starts_at) >= ?
      ORDER BY starts_at LIMIT 4`).all(nowLocal());
    const announcements = db.prepare(`SELECT id, title, body, visibility, published_at FROM announcements
      ORDER BY pinned DESC, published_at DESC LIMIT 4`).all();
    const photoCount = db.prepare('SELECT COUNT(*) FROM photos WHERE owner_id = ?').pluck().get(req.user.id);
    res.render('pages/members', {
      title: 'Members’ portal',
      c: pageContent(db, 'members'),
      ...formsList(req),
      events,
      announcements,
      photoCount,
      photoLimit: config.photoLimit,
    });
  });

  return router;
};
