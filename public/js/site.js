// Site behaviour: mobile menu, copy buttons, confirmations, gallery slider and photo viewer.
// The only script on the site.

document.addEventListener('click', (e) => {
  const toggle = e.target.closest('.nav-toggle');
  if (toggle) {
    const nav = document.getElementById('site-nav');
    const open = nav.classList.toggle('open');
    toggle.setAttribute('aria-expanded', String(open));
    return;
  }
  const copy = e.target.closest('[data-copy]');
  if (copy && navigator.clipboard) {
    navigator.clipboard.writeText(copy.dataset.copy).then(() => {
      const label = copy.textContent;
      copy.textContent = 'Copied';
      setTimeout(() => { copy.textContent = label; }, 1600);
    });
  }
});

// Filters that apply as soon as a choice is made.
document.addEventListener('change', (e) => {
  if (e.target.matches('[data-autosubmit]')) e.target.form.requestSubmit();
});

// Formatting buttons for page text: wrap or prefix the selected text with the simple marks.
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.md-toolbar [data-md]');
  if (!btn) return;
  const area = document.getElementById(btn.closest('.md-toolbar').dataset.for);
  const { selectionStart: a, selectionEnd: b, value } = area;
  const selected = value.slice(a, b);
  const lineStart = value.lastIndexOf('\n', a - 1) + 1;
  let insert;
  let from = a;
  let to = b;
  switch (btn.dataset.md) {
    case 'bold': insert = `**${selected || 'bold text'}**`; break;
    case 'italic': insert = `*${selected || 'italic text'}*`; break;
    case 'link': {
      const url = window.prompt('Link to (a web address, or a page such as /gallery):', 'https://');
      if (!url) return;
      insert = `[${selected || 'link text'}](${url.trim()})`;
      break;
    }
    case 'heading': from = lineStart; insert = `## ${value.slice(lineStart, b).replace(/^#+\s*/, '') || 'Heading'}`; break;
    case 'list': from = lineStart; insert = (value.slice(lineStart, b) || 'item').split('\n').map((l) => `- ${l.replace(/^[-*]\s+/, '')}`).join('\n'); break;
    default: return;
  }
  area.focus();
  area.setRangeText(insert, from, to, 'select');
  area.dispatchEvent(new Event('input', { bubbles: true }));
});

// Ask before destructive actions.
document.addEventListener('submit', (e) => {
  const msg = e.target.dataset.confirm;
  if (msg && !window.confirm(msg)) e.preventDefault();
});

// Discourage saving photos with right-click or dragging. (Only resized, credited copies are
// ever served, which is the real protection.)
['contextmenu', 'dragstart'].forEach((type) => {
  document.addEventListener(type, (e) => {
    if (e.target.closest('.protect, .lightbox')) e.preventDefault();
  });
});

// Gallery catalogue slider: arrow buttons and keyboard move one panel at a time.
document.querySelectorAll('[data-slider]').forEach((track) => {
  const root = track.closest('.catalogues');
  const buttons = root.querySelectorAll('[data-slide]');
  const panelWidth = () => track.firstElementChild?.getBoundingClientRect().width || track.clientWidth;
  const update = () => {
    const max = track.scrollWidth - track.clientWidth - 2;
    buttons.forEach((b) => { b.disabled = Number(b.dataset.slide) < 0 ? track.scrollLeft <= 2 : track.scrollLeft >= max; });
  };
  buttons.forEach((b) => b.addEventListener('click', () => {
    track.scrollBy({ left: Number(b.dataset.slide) * panelWidth(), behavior: 'smooth' });
  }));
  // A vertical mouse wheel scrolls the panels sideways, like the sliders it is modelled on.
  track.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const max = track.scrollWidth - track.clientWidth;
    if ((e.deltaY < 0 && track.scrollLeft <= 0) || (e.deltaY > 0 && track.scrollLeft >= max - 1)) return;
    e.preventDefault();
    track.scrollBy({ left: e.deltaY });
  }, { passive: false });
  track.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
});

// Photo viewer for a category page.
(() => {
  const grid = document.querySelector('[data-lightbox]');
  const box = document.querySelector('.lightbox');
  if (!grid || !box) return;
  // Only the tiles currently shown (a search on "Your photos" may hide some).
  let tiles = [];
  const visibleTiles = () => [...grid.querySelectorAll('.photo-tile')].filter((t) => !t.closest('[hidden]'));
  const img = box.querySelector('img');
  const title = box.querySelector('.title');
  const by = box.querySelector('.by');
  const caption = box.querySelector('.caption');
  const exposure = box.querySelector('.exposure');
  let index = 0;
  let lastFocus = null;

  const show = (i) => {
    index = (i + tiles.length) % tiles.length;
    const t = tiles[index];
    img.src = t.getAttribute('href');
    img.alt = `${t.dataset.title}, by ${t.dataset.by}`;
    title.textContent = t.dataset.title;
    by.textContent = t.dataset.by;
    caption.textContent = t.dataset.caption || '';
    exposure.textContent = t.dataset.exposure || '';
    exposure.hidden = !t.dataset.exposure;
    // Load the neighbours so moving through the set feels instant.
    [index + 1, index - 1].forEach((n) => { new Image().src = tiles[(n + tiles.length) % tiles.length].getAttribute('href'); });
  };
  const open = (i) => {
    lastFocus = document.activeElement;
    show(i);
    box.hidden = false;
    document.body.classList.add('lightbox-open');
    box.querySelector('.lightbox-close').focus();
  };
  const close = () => {
    box.hidden = true;
    img.removeAttribute('src');
    document.body.classList.remove('lightbox-open');
    lastFocus?.focus();
  };

  grid.addEventListener('click', (e) => {
    const t = e.target.closest('.photo-tile');
    if (!t) return;
    e.preventDefault();
    tiles = visibleTiles();
    open(tiles.indexOf(t));
  });
  box.querySelector('.lightbox-close').addEventListener('click', close);
  box.querySelector('.prev').addEventListener('click', () => show(index - 1));
  box.querySelector('.next').addEventListener('click', () => show(index + 1));
  box.addEventListener('click', (e) => { if (e.target === box || e.target.classList.contains('lightbox-figure')) close(); });
  document.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') show(index - 1);
    else if (e.key === 'ArrowRight') show(index + 1);
  });
  // Swipe on phones.
  let startX = null;
  box.addEventListener('touchstart', (e) => { startX = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (startX === null) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
    startX = null;
  });
})();

// Tabs over the sections of one form (admin member page). Without the script every section shows.
document.querySelectorAll('form[data-tabs]').forEach((form) => {
  const links = [...form.querySelectorAll('.tabs a')];
  const panels = [...form.querySelectorAll('[data-tab-panel]')];
  const input = form.querySelector('[data-tab-input]');
  const select = (id, focus) => {
    if (!panels.some((p) => p.id === id)) id = panels[0].id;
    panels.forEach((p) => { p.hidden = p.id !== id; });
    links.forEach((a) => {
      const on = a.getAttribute('href') === `#${id}`;
      a.setAttribute('aria-selected', String(on));
      a.setAttribute('role', 'tab');
      if (on && focus) a.focus();
    });
    if (input) input.value = id;
  };
  form.classList.add('tabs-ready');
  form.querySelector('.tabs').setAttribute('role', 'tablist');
  links.forEach((a) => a.addEventListener('click', (e) => {
    e.preventDefault();
    const id = a.getAttribute('href').slice(1);
    select(id);
    history.replaceState(null, '', `#${id}`);
  }));
  // A problem in a hidden tab: show that tab so the browser can point at the field.
  form.addEventListener('invalid', (e) => {
    const panel = e.target.closest('[data-tab-panel]');
    if (panel?.hidden) select(panel.id);
  }, true);
  select(location.hash.slice(1));
});

// Social media rows: add, remove, and show the name box for "Other".
document.querySelectorAll('[data-social-rows]').forEach((rows) => {
  const section = rows.parentElement;
  const template = section.querySelector('[data-social-template]');
  const add = section.querySelector('[data-social-add]');
  const max = Number(rows.dataset.max) || 20;
  const refresh = () => { add.hidden = rows.children.length >= max; };
  add.addEventListener('click', () => {
    const last = rows.lastElementChild;
    rows.append(template.content.cloneNode(true));
    const row = rows.lastElementChild;
    // Default to the platform of the row above, which is usually what comes next.
    if (last) {
      row.querySelector('select').value = last.querySelector('select').value;
      row.classList.toggle('is-other', row.querySelector('select').value === 'other');
    }
    row.querySelector('input[name="social_url"]').focus();
    refresh();
  });
  rows.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-social-remove]');
    if (!btn) return;
    const row = btn.closest('[data-social-row]');
    if (rows.children.length === 1) row.querySelectorAll('input').forEach((i) => { i.value = ''; });
    else row.remove();
    refresh();
  });
  rows.addEventListener('change', (e) => {
    if (!e.target.matches('select')) return;
    const row = e.target.closest('[data-social-row]');
    row.classList.toggle('is-other', e.target.value === 'other');
    if (e.target.value === 'other') row.querySelector('.social-label').focus();
  });
  refresh();
});

// Membership years: live count, earlier decades, and ticking a range of years at once.
document.querySelectorAll('[data-year-picker]').forEach((picker) => {
  const boxes = () => [...picker.querySelectorAll('input[name="years"]')];
  const count = picker.querySelector('[data-year-count]');
  const update = () => {
    const n = boxes().filter((b) => b.checked).length;
    count.textContent = `${n} year${n === 1 ? '' : 's'} ticked`;
  };
  picker.addEventListener('change', update);
  picker.querySelector('[data-year-early]')?.addEventListener('click', (e) => {
    picker.querySelectorAll('[data-early]').forEach((d) => { d.hidden = false; });
    e.target.remove();
  });
  const range = picker.querySelector('[data-year-range]');
  range.hidden = false;
  const [from, to] = range.querySelectorAll('input');
  range.querySelector('button').addEventListener('click', () => {
    let a = Number(from.value);
    let b = Number(to.value || from.value);
    if (!a) { from.focus(); return; }
    if (a > b) [a, b] = [b, a];
    boxes().forEach((box) => {
      const y = Number(box.value);
      if (y >= a && y <= b) {
        box.checked = true;
        box.closest('[data-early]')?.removeAttribute('hidden');
      }
    });
    from.value = '';
    to.value = '';
    update();
  });
  // Enter in the range boxes ticks the years instead of saving the whole form.
  range.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); range.querySelector('button').click(); }
  });
});

// Preview a picture chosen for an announcement or activity before it is uploaded.
document.addEventListener('change', (e) => {
  const input = e.target.closest('[data-image-input]');
  if (!input) return;
  const preview = input.closest('.image-field').querySelector('[data-image-preview]');
  const file = input.files[0];
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = () => {
    preview.classList.remove('is-empty');
    preview.replaceChildren(Object.assign(document.createElement('img'), { src: reader.result, alt: 'Chosen picture' }));
  };
  reader.readAsDataURL(file);
});

// Leaving the site: links to other websites first show a short note with Proceed and Cancel.
// The Proceed button fills like a progress bar; when it is full (5 seconds) the visitor is
// taken there. Cancel, Escape or a click outside the card stays on the site.
(() => {
  const dialog = document.querySelector('[data-leave-dialog]');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const SECONDS = 5;
  const go = dialog.querySelector('[data-leave-go]');
  const fill = dialog.querySelector('.leave-fill');
  const count = dialog.querySelector('[data-leave-count]');
  const logoBox = dialog.querySelector('[data-leave-logo]');
  let target = null;
  let timer = null;
  let ticker = null;

  const stop = () => { clearTimeout(timer); clearInterval(ticker); timer = null; ticker = null; };
  const leave = () => { stop(); if (target) window.location.assign(target); };

  const open = (link) => {
    const url = new URL(link.href);
    target = url.href;
    const host = url.hostname.replace(/^www\./, '');
    dialog.querySelector('[data-leave-name]').textContent = link.dataset.leaveName || host;
    dialog.querySelector('[data-leave-host]').textContent = host;
    logoBox.hidden = !link.dataset.leaveLogo;
    if (link.dataset.leaveLogo) logoBox.querySelector('img').src = link.dataset.leaveLogo;

    // Restart the fill animation from empty.
    fill.style.animation = 'none';
    void fill.offsetWidth; // eslint-disable-line no-void
    fill.style.animation = '';
    dialog.style.setProperty('--leave-seconds', `${SECONDS}s`);
    let left = SECONDS;
    count.textContent = left;
    dialog.showModal();
    go.focus();
    ticker = setInterval(() => { left = Math.max(0, left - 1); count.textContent = left; }, 1000);
    timer = setTimeout(leave, SECONDS * 1000);
  };

  const isExternal = (a) => {
    if (!a.href || a.target === '_blank' || a.hasAttribute('download') || a.dataset.noLeave !== undefined) return false;
    try {
      const url = new URL(a.href, location.href);
      return /^https?:$/.test(url.protocol) && url.hostname !== location.hostname;
    } catch { return false; }
  };

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || !(a.dataset.leave !== undefined || isExternal(a))) return;
    e.preventDefault();
    open(a);
  });
  go.addEventListener('click', leave);
  dialog.querySelector('[data-leave-cancel]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', stop);
  // Coming back with the browser's Back button: do not leave again from a stale page.
  window.addEventListener('pageshow', (e) => { if (e.persisted && dialog.open) dialog.close(); });
})();

// "Your photos": search, category filter and sort update the grid as you type.
// Same rules as the server: every word must appear in the title, caption or a category.
(() => {
  const form = document.querySelector('[data-photo-search]');
  const grid = document.querySelector('[data-photo-grid]');
  if (!form || !grid) return;
  const cards = [...grid.children];
  const total = cards.length;
  const count = document.querySelector('[data-photo-count]');
  const empty = document.querySelector('[data-photo-empty]');
  const q = form.elements.q;
  const cat = form.elements.cat;
  const sort = form.elements.sort;
  form.querySelector('[data-search-submit]').hidden = true;

  const compare = {
    newest: (a, b) => b.dataset.created.localeCompare(a.dataset.created) || b.dataset.id - a.dataset.id,
    oldest: (a, b) => a.dataset.created.localeCompare(b.dataset.created) || a.dataset.id - b.dataset.id,
    title: (a, b) => a.dataset.title.localeCompare(b.dataset.title),
  };

  const apply = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const c = cat.value;
    let shown = 0;
    cards.forEach((card) => {
      const ok = words.every((w) => card.dataset.search.includes(w)) && (!c || card.dataset.cats.split(',').includes(c));
      card.hidden = !ok;
      if (ok) shown += 1;
    });
    [...cards].sort(compare[sort.value] || compare.newest).forEach((card) => grid.append(card));
    count.textContent = shown === total ? `${total} photo${total === 1 ? '' : 's'}` : `Showing ${shown} of ${total} photos`;
    empty.hidden = shown > 0;
    // Keep the address in step, so a reload or the Back button shows the same results.
    const params = new URLSearchParams();
    if (q.value.trim()) params.set('q', q.value.trim());
    if (c) params.set('cat', c);
    if (sort.value !== 'newest') params.set('sort', sort.value);
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  };

  q.addEventListener('input', apply);
  cat.addEventListener('change', apply);
  sort.addEventListener('change', apply);
  form.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Escape' && q.value) { q.value = ''; apply(); } });
  document.querySelector('[data-search-clear]')?.addEventListener('click', (e) => {
    e.preventDefault();
    q.value = '';
    cat.value = '';
    apply();
    q.focus();
  });
  apply();
})();
