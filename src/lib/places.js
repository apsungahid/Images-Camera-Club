// Photo locations. The browser looks places up with MapTiler and posts:
//   place_name   what the member picked, e.g. "Osmeña Peak, Dalaguete, Cebu"
//   place_town   the town part of it, e.g. "Dalaguete, Cebu"
//   place_country, place_lat, place_lng, place_precision ('town' by default, or 'exact')
// With 'town', only the town name and a rounded point are kept, so a home or a nest is never pinned.

const TOWN_GRID = 20; // 1/20 of a degree: about 5.5 km

const roundTo = (n, grid) => Math.round(n * grid) / grid;
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// -> { place: null } (no location), { place: {...} } or { error }
function parsePlace(body) {
  const name = clean(body.place_name, 160);
  if (!name) return { place: null };
  const lat = Number(body.place_lat);
  const lng = Number(body.place_lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
    return { error: 'Please choose the location from the suggestions, or clear it.' };
  }
  const precision = body.place_precision === 'exact' ? 'exact' : 'town';
  const country = clean(body.place_country, 60) || null;
  const town = clean(body.place_town, 160) || name;
  if (precision === 'exact') return { place: { name, town, country, lat: roundTo(lat, 1e5), lng: roundTo(lng, 1e5), precision } };
  return { place: { name: town, town, country, lat: roundTo(lat, TOWN_GRID), lng: roundTo(lng, TOWN_GRID), precision } };
}

// Columns for an INSERT/UPDATE, in this order: place_name, place_town, place_country, place_lat, place_lng, place_precision.
const PLACE_COLUMNS = ['place_name', 'place_town', 'place_country', 'place_lat', 'place_lng', 'place_precision'];
const placeValues = (p) => (p ? [p.name, p.town, p.country, p.lat, p.lng, p.precision] : PLACE_COLUMNS.map(() => null));

// How a place is shown: "Osmeña Peak, Dalaguete, Cebu", adding the country when it is not the Philippines.
function placeLabel(photo) {
  if (!photo.place_name) return '';
  const c = photo.place_country;
  return c && c !== 'Philippines' && !photo.place_name.includes(c) ? `${photo.place_name}, ${c}` : photo.place_name;
}

module.exports = { parsePlace, placeValues, placeLabel, PLACE_COLUMNS, TOWN_GRID };
