// About page: members' photographs pinned on a map (MapLibre, with MapTiler's map).
// Loads only when the map comes near the screen. Pins close together merge into a numbered
// circle; at the closest zoom, photos at the same spot open as a small strip to choose from.
const el = document.querySelector('[data-photo-map]');
const tilesBox = document.querySelector('.photo-map-tiles');
const CEBU = [123.89, 10.32];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (el) {
  const start = () => build().catch(() => {
    const note = document.createElement('p');
    note.className = 'photo-map-loading muted small';
    note.textContent = 'The map could not be loaded right now.';
    el.replaceChildren(note);
    el.classList.add('is-failed');
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
    }, { rootMargin: '400px' });
    io.observe(el);
  } else {
    start();
  }
}

async function build() {
  const [maplibregl, data] = await Promise.all([
    import('/vendor/maplibre/maplibre-gl.mjs'),
    fetch('/about/map.json', { credentials: 'same-origin' }).then((r) => r.json()),
  ]);
  const photos = data.photos || [];
  const byId = new Map(photos.map((p) => [p.id, p]));

  // Hidden tiles the photo viewer moves through (same viewer as the gallery).
  tilesBox.innerHTML = photos.map((p) => `<a class="photo-tile" href="${esc(p.src)}" data-id="${p.id}" data-title="${esc(p.title)}" data-by="${esc(p.by)}" data-caption="${esc(p.caption)}" data-exposure="${esc(p.exposure)}" data-place="${esc(p.place)}" tabindex="-1"></a>`).join('');
  const view = (id) => tilesBox.querySelector(`[data-id="${id}"]`)?.click();

  el.innerHTML = '';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const map = new maplibregl.Map({
    container: el,
    style: `https://api.maptiler.com/maps/${encodeURIComponent(el.dataset.style)}/style.json?key=${encodeURIComponent(el.dataset.key)}`,
    center: CEBU,
    zoom: 7,
    minZoom: 1.2,
    maxZoom: 16,
    cooperativeGestures: true, // scrolling the page does not zoom the map by accident
    attributionControl: { compact: true },
    fadeDuration: reduceMotion ? 0 : 300,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.FullscreenControl(), 'top-right');

  // Start with every photo in view, but not closer than the whole of Cebu.
  if (photos.length) {
    const b = new maplibregl.LngLatBounds();
    photos.forEach((p) => b.extend([p.lng, p.lat]));
    map.fitBounds(b, { padding: 60, maxZoom: 8, duration: 0 });
  }

  await new Promise((resolve, reject) => {
    map.once('load', resolve);
    // The map style itself failed (e.g. MapTiler refused the key): say so instead of a blank box.
    map.on('error', (e) => { if (!map.isStyleLoaded() && /style/i.test(String(e?.error?.url || e?.error?.message || ''))) reject(e.error); });
  });
  map.addSource('photos', {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: photos.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { id: p.id } })),
    },
    cluster: true,
    clusterRadius: 46,
    clusterMaxZoom: 15,
  });
  // An invisible layer so the source's clusters are worked out; the pins themselves are HTML (photos).
  map.addLayer({ id: 'photos-anchor', type: 'circle', source: 'photos', paint: { 'circle-radius': 0, 'circle-opacity': 0 } });

  const source = map.getSource('photos');
  const markers = new Map(); // key -> Marker, on screen now
  const coverOf = new Map(); // cluster id -> a photo for its picture
  let popup = null;

  const pinFor = (photo, count) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = count ? 'map-pin map-pin-group' : 'map-pin';
    b.innerHTML = `<img src="${esc(photo?.thumb || '')}" alt="" loading="lazy" draggable="false">${count ? `<span class="map-pin-count">${count}</span>` : ''}`;
    b.setAttribute('aria-label', count ? `${count} photographs here; zoom in` : `${photo.title} by ${photo.by}${photo.place ? `, ${photo.place}` : ''}`);
    return b;
  };

  const showStrip = (lngLat, list) => {
    popup?.remove();
    const shown = list.slice(0, 24);
    const html = `<div class="map-strip"><p class="map-strip-head">${list.length} photographs · ${esc(list[0].place)}</p><div class="map-strip-row">${shown.map((p) => `<button type="button" data-view="${p.id}" title="${esc(p.title)} · ${esc(p.by)}"><img src="${esc(p.thumb)}" alt="${esc(p.title)}"></button>`).join('')}</div></div>`;
    popup = new maplibregl.Popup({ offset: 28, maxWidth: '360px', className: 'map-popup' }).setLngLat(lngLat).setHTML(html).addTo(map);
    popup.getElement().addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) view(Number(b.dataset.view)); });
  };

  const refresh = () => {
    const seen = new Set();
    for (const f of map.querySourceFeatures('photos')) {
      const props = f.properties;
      const key = props.cluster ? `c${props.cluster_id}` : `p${props.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (markers.has(key)) continue;
      const lngLat = f.geometry.coordinates;
      let node;
      if (props.cluster) {
        node = pinFor(coverOf.get(props.cluster_id), props.point_count);
        if (!coverOf.has(props.cluster_id)) {
          source.getClusterLeaves(props.cluster_id, 1, 0).then((leaves) => {
            const p = byId.get(leaves[0]?.properties.id);
            if (!p) return;
            coverOf.set(props.cluster_id, p);
            node.querySelector('img').src = p.thumb;
          }).catch(() => {});
        }
        node.addEventListener('click', async () => {
          const zoom = await source.getClusterExpansionZoom(props.cluster_id);
          if (zoom <= map.getMaxZoom() - 1 && zoom > map.getZoom() + 0.2) {
            map.easeTo({ center: lngLat, zoom, duration: reduceMotion ? 0 : 500 });
          } else {
            // The same spot (or town): choose from a strip of the photos there.
            const leaves = await source.getClusterLeaves(props.cluster_id, 200, 0);
            showStrip(lngLat, leaves.map((l) => byId.get(l.properties.id)).filter(Boolean));
          }
        });
      } else {
        const p = byId.get(props.id);
        if (!p) continue;
        node = pinFor(p, 0);
        node.addEventListener('click', () => view(p.id));
        node.addEventListener('mouseenter', () => {
          popup?.remove();
          popup = new maplibregl.Popup({ offset: 30, closeButton: false, className: 'map-popup map-popup-hover' })
            .setLngLat(lngLat)
            .setHTML(`<strong>${esc(p.title)}</strong><span>${esc(p.by)}</span>${p.place ? `<span class="muted">${esc(p.place)}</span>` : ''}`)
            .addTo(map);
        });
        node.addEventListener('mouseleave', () => { if (popup?.getElement()?.classList.contains('map-popup-hover')) popup.remove(); });
      }
      markers.set(key, new maplibregl.Marker({ element: node, anchor: 'bottom' }).setLngLat(lngLat).addTo(map));
    }
    for (const [key, m] of markers) {
      if (!seen.has(key)) { m.remove(); markers.delete(key); }
    }
  };
  map.on('render', () => { if (map.isSourceLoaded('photos')) refresh(); });
  map.on('zoomstart', () => popup?.remove());
}
