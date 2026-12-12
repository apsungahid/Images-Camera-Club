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
  const place = box.querySelector('.place');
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
    if (place) { place.textContent = t.dataset.place || ''; place.hidden = !t.dataset.place; }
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

// "Your photos": Edit opens the form right under the photo's row, without leaving the page.
(() => {
  const grid = document.querySelector('[data-photo-grid]');
  const template = document.querySelector('[data-edit-template]');
  if (!grid || !template) return;
  let panel = grid.querySelector('[data-edit-panel]'); // opened by the server (?edit=) when the script was not running
  let card = panel ? panel.previousElementSibling : null;

  // The last visible card in the same row as `c`, so the panel opens below the whole row.
  const rowEnd = (c) => {
    const top = c.offsetTop;
    let end = c;
    for (let n = c.nextElementSibling; n; n = n.nextElementSibling) {
      if (n.matches('[data-edit-panel]') || n.hidden) continue;
      if (n.offsetTop !== top) break;
      end = n;
    }
    return end;
  };
  const place = () => {
    if (!panel || !card) return;
    rowEnd(card).after(panel);
    // A small pointer on the panel's top edge, under the photo being edited.
    const x = card.getBoundingClientRect().left - grid.getBoundingClientRect().left + card.offsetWidth / 2 - 8;
    panel.style.setProperty('--edit-arrow', `${Math.round(x)}px`);
  };

  const close = () => {
    if (!panel) return;
    panel.remove();
    card?.classList.remove('is-editing');
    card?.querySelector('[data-edit-link]')?.setAttribute('aria-expanded', 'false');
    const back = card;
    panel = null;
    card = null;
    back?.querySelector('[data-edit-link]')?.focus({ preventScroll: true });
    if (location.search.includes('edit=')) {
      const params = new URLSearchParams(location.search);
      params.delete('edit');
      history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    }
  };

  const open = (c) => {
    if (card === c) { close(); return; }
    close();
    const d = JSON.parse(c.dataset.edit);
    panel = template.content.firstElementChild.cloneNode(true);
    const f = (name) => panel.querySelector(`[data-f="${name}"]`);
    f('form').action = `/account/photos/${d.id}`;
    f('back').value = location.search.replace(/([?&])edit=\d+&?/, '$1').replace(/[?&]$/, '');
    f('thumb').src = d.thumb;
    f('thumb').alt = d.title;
    f('title').value = d.title;
    f('main').value = String(d.main);
    panel.querySelectorAll('[data-f="cat"]').forEach((box) => { box.checked = d.cats.includes(Number(box.value)); });
    f('caption').value = d.caption;
    f('aperture').value = d.aperture;
    f('shutter').value = d.shutter;
    f('iso').value = d.iso;
    f('show_exif').checked = d.showExif;
    window.placeField?.init(panel.querySelector('[data-place-field]'), d.place);
    panel.querySelectorAll('[data-edit-close]').forEach((a) => { a.href = `#photo-${d.id}`; });
    card = c;
    card.classList.add('is-editing');
    card.querySelector('[data-edit-link]').setAttribute('aria-expanded', 'true');
    place();
    // Bring the form into view only as far as needed; the page does not jump to the top.
    panel.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    f('title').focus({ preventScroll: true });
  };

  grid.addEventListener('click', (e) => {
    const link = e.target.closest('[data-edit-link]');
    if (link) { e.preventDefault(); open(link.closest('.my-photo')); return; }
    if (e.target.closest('[data-edit-close]')) { e.preventDefault(); close(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && panel && panel.contains(document.activeElement) && document.querySelector('.lightbox')?.hidden !== false) close();
  });
  // Columns change with the window width: keep the panel under the right row.
  let raf = 0;
  window.addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); });
  // A new search hides cards; close the editor so it never sits under a hidden photo.
  document.querySelector('[data-photo-search]')?.addEventListener('input', close);
  document.querySelector('[data-photo-search]')?.addEventListener('change', close);
  if (panel) place();
})();

// Back at a photo after saving: show the confirmation as a notice at the bottom of the screen,
// since the page opens at the photo rather than at the top where messages usually appear.
(() => {
  const bar = document.querySelector('.flash-bar');
  if (bar && /^#photo-\d+$/.test(location.hash)) {
    bar.classList.add('as-toast');
    setTimeout(() => bar.classList.add('is-leaving'), 4500);
    setTimeout(() => bar.remove(), 5000);
  }
})();

// Phone numbers: a searchable country code picker, and no leading 0 in the number.
(() => {
  const groups = document.querySelectorAll('[data-phone]');
  if (!groups.length) return;
  let uid = 0;
  // Characters that stay the same with or without accents, for matching "Curacao" with "Curaçao".
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  groups.forEach((group) => {
    const select = group.querySelector('[data-phone-country]');
    const number = group.querySelector('[data-phone-number]');
    const options = [...select.options].map((o) => ({ code: o.value, dial: o.dataset.dial, name: o.dataset.name }));
    const id = `phone-cc-${uid += 1}`;

    // The leading 0 is the local trunk prefix, not part of the number after a country code.
    // Italian numbers keep it.
    const stripZero = () => {
      if (select.value === 'IT') return;
      const v = number.value;
      const trimmed = v.replace(/^\s*0+/, '');
      if (trimmed !== v) {
        const pos = Math.max(0, (number.selectionStart ?? v.length) - (v.length - trimmed.length));
        number.value = trimmed;
        number.setSelectionRange?.(pos, pos);
      }
    };
    number.addEventListener('input', stripZero);
    stripZero();

    // Picker: a button showing the code, opening a search box with the list of countries.
    const picker = document.createElement('div');
    picker.className = 'cc-picker';
    picker.innerHTML = `
      <button type="button" class="cc-button" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-pop"></button>
      <div class="cc-pop" id="${id}-pop" hidden>
        <input type="search" class="cc-search" placeholder="Search country or code" autocomplete="off"
          role="combobox" aria-expanded="true" aria-controls="${id}-list" aria-autocomplete="list" aria-label="Search country or code">
        <ul class="cc-list" id="${id}-list" role="listbox" aria-label="Country codes"></ul>
        <p class="cc-none" hidden>No country matches. You can type the full number starting with +.</p>
      </div>`;
    select.hidden = true;
    select.tabIndex = -1;
    group.prepend(picker);
    const button = picker.querySelector('.cc-button');
    const pop = picker.querySelector('.cc-pop');
    const search = picker.querySelector('.cc-search');
    const list = picker.querySelector('.cc-list');
    const none = picker.querySelector('.cc-none');
    button.setAttribute('aria-label', `${select.getAttribute('aria-label')}`);

    const current = () => options.find((o) => o.code === select.value) || options[0];
    const showButton = () => {
      const c = current();
      button.innerHTML = `<span class="cc-code">${c.code}</span><span class="cc-dial">+${c.dial}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
      button.title = `${c.name} (+${c.dial})`;
    };
    showButton();

    let shown = [];
    let active = 0;
    const render = () => {
      const q = fold(search.value.trim()).replace(/^\+/, '');
      shown = options.filter((o) => !q || fold(o.name).includes(q) || o.dial.startsWith(q) || o.code.toLowerCase() === q);
      // Best matches first: names or codes starting with what was typed.
      if (q) shown.sort((a, b) => Number(!(fold(a.name).startsWith(q) || a.dial.startsWith(q))) - Number(!(fold(b.name).startsWith(q) || b.dial.startsWith(q))));
      list.innerHTML = shown.map((o, i) => `<li role="option" id="${id}-o${i}" data-code="${o.code}" aria-selected="${o.code === select.value}"${i === active ? ' class="is-active"' : ''}><span class="cc-name">${o.name}</span><span class="cc-dial">+${o.dial}</span></li>`).join('');
      none.hidden = shown.length > 0;
      search.setAttribute('aria-activedescendant', shown.length ? `${id}-o${active}` : '');
      list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
    };
    const open = () => {
      pop.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      search.value = '';
      active = Math.max(0, options.findIndex((o) => o.code === select.value));
      render();
      search.focus();
    };
    const close = (focusButton = true) => {
      if (pop.hidden) return;
      pop.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (focusButton) button.focus();
    };
    const choose = (code) => {
      select.value = code;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      showButton();
      close(false);
      stripZero();
      number.focus();
    };

    button.addEventListener('click', () => (pop.hidden ? open() : close()));
    search.addEventListener('input', () => { active = 0; render(); });
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!shown.length) return;
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
        render();
      } else if (e.key === 'Enter') {
        e.preventDefault(); // never submit the form from the search box
        if (shown[active]) choose(shown[active].code);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'Tab') {
        close(false);
      }
    });
    list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the search box
    list.addEventListener('click', (e) => { const li = e.target.closest('[data-code]'); if (li) choose(li.dataset.code); });
    document.addEventListener('click', (e) => { if (!picker.contains(e.target)) close(false); });
  });
})();

// Photo location: search places with MapTiler, choose town-only or the exact spot,
// and offer the location stored in the photo file (GPS) when there is one.
window.placeField = (() => {
  const API = 'https://api.maptiler.com/geocoding';
  const CEBU = '123.8854,10.3157'; // search results near Cebu come first
  // In the Philippines MapTiler calls the province a "county" and a barangay or village a "place".
  // Best first: the town (municipality), else the barangay; then the province, else the region.
  const TOWN_TYPES = ['municipality', 'locality', 'municipal_district', 'place', 'joint_municipality'];
  const PROVINCE_TYPES = ['county', 'subregion', 'region'];
  // Landmarks (poi) are only included when asked for.
  const SEARCH_TYPES = 'poi,place,locality,municipality,municipal_district,neighbourhood,county,region,country,address,road,major_landform';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const typeOf = (id) => String(id || '').split('.')[0];

  // A MapTiler result -> what is stored: name, town ("Dalaguete, Cebu"), country, lat, lng.
  function describe(f) {
    const ctx = f.context || [];
    const own = (f.place_type || [typeOf(f.id)])[0];
    const find = (types) => types.map((t) => ctx.find((c) => typeOf(c.id) === t)).find(Boolean)?.text || '';
    const townName = TOWN_TYPES.includes(own) ? f.text : find(TOWN_TYPES);
    const province = PROVINCE_TYPES.includes(own) ? f.text : find(PROVINCE_TYPES);
    const country = own === 'country' ? f.text : find(['country']);
    const parts = (list) => [...new Set(list.filter(Boolean))].join(', ');
    const town = parts([townName, province]) || parts([f.text, country]);
    const name = parts([f.text, townName, province]);
    const [lng, lat] = f.center || f.geometry?.coordinates || [];
    return { name, town, country, lat, lng };
  }

  // GPS position from a JPEG's Exif block, or null. Reads only the start of the file.
  async function gpsFromFile(file) {
    if (!file || !/jpe?g$/i.test(file.type || file.name)) return null;
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return null;
    let off = 2;
    while (off + 4 < v.byteLength) {
      const marker = v.getUint16(off);
      const size = v.getUint16(off + 2);
      if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) { // "Exif"
        const tiff = off + 10;
        const le = v.getUint16(tiff) === 0x4949;
        const u16 = (o) => v.getUint16(o, le);
        const u32 = (o) => v.getUint32(o, le);
        const entries = (ifd) => Array.from({ length: u16(ifd) }, (_, i) => ifd + 2 + i * 12);
        const gpsEntry = entries(tiff + u32(tiff + 4)).find((e) => u16(e) === 0x8825);
        if (!gpsEntry) return null;
        const tags = {};
        for (const e of entries(tiff + u32(gpsEntry + 8))) tags[u16(e)] = e;
        const ref = (tag) => (tags[tag] ? String.fromCharCode(v.getUint8(tags[tag] + 8)) : '');
        const dms = (tag) => {
          if (!tags[tag]) return NaN;
          const at = tiff + u32(tags[tag] + 8);
          const r = (i) => u32(at + i * 8) / u32(at + i * 8 + 4);
          return r(0) + r(1) / 60 + r(2) / 3600;
        };
        let lat = dms(2);
        let lng = dms(4);
        if (ref(1) === 'S') lat = -lat;
        if (ref(3) === 'W') lng = -lng;
        return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) ? { lat, lng } : null;
      }
      if ((marker & 0xff00) !== 0xff00) return null;
      off += 2 + size;
    }
    return null;
  }

  function init(root, place) {
    if (!root || root.dataset.ready) return;
    root.dataset.ready = '1';
    const key = root.dataset.key;
    const f = (n) => root.querySelector(`[data-p="${n}"]`);
    const chosen = root.querySelector('[data-place-chosen]');
    const label = root.querySelector('[data-place-label]');
    const countryEl = root.querySelector('[data-place-country]');
    const box = root.querySelector('[data-place-searchbox]');
    const input = root.querySelector('[data-place-input]');
    const results = root.querySelector('[data-place-results]');
    const precision = root.querySelector('[data-place-precision]');
    const suggest = root.querySelector('[data-place-suggest]');
    const exact = () => root.querySelector('input[name="place_precision"][value="exact"]').checked;
    const listId = `place-list-${Math.random().toString(36).slice(2, 8)}`;
    results.id = listId;
    input.setAttribute('aria-controls', listId);

    const showChosen = () => {
      const has = Boolean(f('name').value);
      chosen.hidden = !has;
      precision.hidden = !has;
      box.hidden = has;
      if (has) suggest.hidden = true;
      label.textContent = exact() ? f('name').value : (f('town').value || f('name').value);
      countryEl.textContent = f('country').value && f('country').value !== 'Philippines' ? f('country').value : '';
    };
    const set = (p, how) => {
      f('name').value = p ? p.name : '';
      f('town').value = p ? p.town || '' : '';
      f('country').value = p ? p.country || '' : '';
      f('lat').value = p ? p.lat : '';
      f('lng').value = p ? p.lng : '';
      if (p) root.querySelector(`input[name="place_precision"][value="${how || p.precision || 'town'}"]`).checked = true;
      showChosen();
    };
    if (place !== undefined) set(place);

    let found = [];
    let active = -1;
    let timer = 0;
    let ctrl = null;
    const closeList = () => { results.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
    const renderList = (message) => {
      results.innerHTML = message
        ? `<li class="place-msg">${esc(message)}</li>`
        : found.map((p, i) => `<li role="option" id="${listId}-${i}" data-i="${i}"${i === active ? ' class="is-active" aria-selected="true"' : ''}><strong>${esc(p.name.split(', ')[0])}</strong><span>${esc([p.town, p.country].filter(Boolean).join(' · '))}</span></li>`).join('');
      results.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      input.setAttribute('aria-activedescendant', active >= 0 ? `${listId}-${active}` : '');
    };
    const search = async (q) => {
      ctrl?.abort();
      ctrl = new AbortController();
      try {
        const url = `${API}/${encodeURIComponent(q)}.json?key=${encodeURIComponent(key)}&autocomplete=true&fuzzyMatch=true&limit=6&language=en&proximity=${CEBU}&types=${SEARCH_TYPES}`;
        const r = await fetch(url, { signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        const data = await r.json();
        found = (data.features || []).map(describe).filter((p) => Number.isFinite(p.lat));
        active = found.length ? 0 : -1;
        renderList(found.length ? '' : 'No places found. Try a nearby town.');
      } catch (e) {
        if (e.name !== 'AbortError') renderList('Place search is not available right now.');
      }
    };
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { closeList(); return; }
      timer = setTimeout(() => search(q), 250);
    });
    input.addEventListener('keydown', (e) => {
      if (results.hidden || !found.length) { if (e.key === 'Enter') e.preventDefault(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
        renderList();
      } else if (e.key === 'Enter') {
        e.preventDefault(); // never submit the form from here
        if (found[active]) { set(found[active], 'town'); closeList(); input.value = ''; }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeList();
      }
    });
    results.addEventListener('mousedown', (e) => e.preventDefault());
    results.addEventListener('click', (e) => {
      const li = e.target.closest('[data-i]');
      if (!li) return;
      set(found[Number(li.dataset.i)], 'town');
      closeList();
      input.value = '';
    });
    input.addEventListener('blur', () => setTimeout(closeList, 150));
    root.querySelector('[data-place-change]').addEventListener('click', () => {
      box.hidden = false;
      input.focus();
    });
    root.querySelector('[data-place-remove]').addEventListener('click', () => { set(null); input.focus(); });
    precision.addEventListener('change', showChosen);

    // On the upload form: offer the place stored in the photo file.
    const file = root.closest('form')?.querySelector('input[type="file"]');
    file?.addEventListener('change', async () => {
      suggest.hidden = true;
      if (f('name').value) return;
      const gps = await gpsFromFile(file.files[0]).catch(() => null);
      if (!gps) return;
      try {
        const r = await fetch(`${API}/${gps.lng},${gps.lat}.json?key=${encodeURIComponent(key)}&language=en&types=municipality,locality,place&limit=1`);
        const feature = (await r.json()).features?.[0];
        if (!feature) return;
        const p = { ...describe(feature), lat: gps.lat, lng: gps.lng };
        suggest.innerHTML = `This photo’s file says it was taken near <strong>${esc(p.town)}</strong>. <button type="button" class="btn btn-ghost btn-sm">Use this</button>`;
        suggest.hidden = false;
        suggest.querySelector('button').addEventListener('click', () => set(p, 'town'), { once: true });
      } catch { /* no suggestion */ }
    });
  }

  document.querySelectorAll('[data-place-field]').forEach((el) => init(el));
  return { init };
})();

// Members' portal: search the forms and surveys, and filter by status, as you type.
(() => {
  const form = document.querySelector('[data-form-search]');
  const list = document.querySelector('[data-form-list]');
  if (!form || !list) return;
  const input = form.querySelector('input[name="q"]');
  const empty = document.querySelector('[data-form-empty]');
  const items = [...list.children];
  form.querySelector('[data-search-submit]').hidden = true;

  const apply = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const status = form.querySelector('input[name="status"]:checked')?.value || 'all';
    let shown = 0;
    for (const li of items) {
      const ok = words.every((w) => li.dataset.search.includes(w))
        && (status === 'all' || (status === 'open') === (li.dataset.open === '1'));
      li.hidden = !ok;
      if (ok) shown += 1;
    }
    empty.hidden = shown > 0;
    const params = new URLSearchParams();
    if (input.value.trim()) params.set('q', input.value.trim());
    if (status !== 'all') params.set('status', status);
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  };
  form.addEventListener('input', apply);
  form.addEventListener('change', apply);
  form.addEventListener('submit', (e) => { e.preventDefault(); apply(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value) { input.value = ''; apply(); } });
  document.querySelector('[data-form-clear]')?.addEventListener('click', (e) => {
    e.preventDefault();
    input.value = '';
    form.querySelector('input[name="status"][value="all"]').checked = true;
    apply();
  });
})();
