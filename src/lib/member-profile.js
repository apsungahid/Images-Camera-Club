// Member details shared by the admin member page and the member's own account page:
// profile fields, social media links and membership-year helpers.
const { z } = require('zod');
const phone = require('./phone');

// Most common first; "Other" lets members name any platform themselves.
const PLATFORMS = [
  { key: 'facebook', name: 'Facebook', base: 'https://www.facebook.com/' },
  { key: 'instagram', name: 'Instagram', base: 'https://www.instagram.com/' },
  { key: 'x', name: 'X (Twitter)', base: 'https://x.com/' },
  { key: 'threads', name: 'Threads', base: 'https://www.threads.net/@' },
  { key: 'tiktok', name: 'TikTok', base: 'https://www.tiktok.com/@' },
  { key: 'youtube', name: 'YouTube', base: 'https://www.youtube.com/@' },
  { key: 'flickr', name: 'Flickr', base: 'https://www.flickr.com/photos/' },
  { key: '500px', name: '500px', base: 'https://500px.com/p/' },
  { key: 'behance', name: 'Behance', base: 'https://www.behance.net/' },
  { key: 'vsco', name: 'VSCO', base: 'https://vsco.co/' },
  { key: 'linkedin', name: 'LinkedIn', base: 'https://www.linkedin.com/in/' },
  { key: 'website', name: 'Website / portfolio', base: null },
  { key: 'other', name: 'Other…', base: null },
];
const PLATFORM = Object.fromEntries(PLATFORMS.map((p) => [p.key, p]));
const MAX_LINKS = 20;

const SHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const text = (max, label) => z.string().trim().max(max, `${label}: at most ${max} characters.`).optional().default('');

// Fields a member may change about themselves (administrators can change them too).
const profileSchema = z.object({
  display_name: z.string().trim().min(2, 'Please enter the full name.').max(80, 'Full name: at most 80 characters.'),
  nickname: text(40, 'Nickname'),
  email: z.union([z.literal(''), z.string().trim().toLowerCase().email('Please enter a valid email address, or leave it empty.')]).optional().default(''),
  phone: text(40, 'Mobile number'),
  city: text(80, 'City or town'),
  birth_month: z.string().optional().default(''),
  birth_day: z.string().optional().default(''),
  shirt_size: z.union([z.literal(''), z.enum(SHIRT_SIZES)]).optional().default(''),
  bio: text(1000, 'About'),
  interests: text(300, 'What you like to photograph'),
  gear: text(500, 'Camera gear'),
  emergency_name: text(80, 'Emergency contact name'),
  emergency_relation: text(40, 'Emergency contact relationship'),
  emergency_phone: text(40, 'Emergency contact number'),
});

// 'MM-DD', '' (not given) or null (not a real date).
function birthdayFrom(month, day) {
  if (!month && !day) return '';
  const m = Number(month);
  const d = Number(day);
  if (!Number.isInteger(m) || !Number.isInteger(d) || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(2000, m, 0)).getUTCDate()) return null; // 2000 is a leap year: 29 Feb is allowed
  return `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatBirthday(mmdd) {
  if (!mmdd) return '';
  const [m, d] = mmdd.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

// Parse the posted profile. Returns { data } (ready for the users table) or { error }.
function parseProfile(body) {
  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { birth_month: bm, birth_day: bd, ...rest } = parsed.data;
  const birthday = birthdayFrom(bm, bd);
  if (birthday === null) return { error: 'Please choose a real birthday (month and day), or leave both empty.' };
  const mobile = phone.joinPhone(body.phone_country, rest.phone, 'Mobile number');
  if (mobile.error) return { error: mobile.error };
  const emergency = phone.joinPhone(body.emergency_phone_country, rest.emergency_phone, 'Emergency contact number');
  if (emergency.error) return { error: emergency.error };
  return { data: { ...rest, phone: mobile.value, emergency_phone: emergency.value, birthday } };
}

// One link: a full address, a bare domain, or a username for platforms with a profile address.
function normalizeLink(platformKey, value) {
  const p = PLATFORM[platformKey];
  if (!p) return { error: 'Please choose a platform for each link.' };
  let v = String(value ?? '').trim();
  if (!v) return { error: `Please enter the ${p.key === 'other' ? '' : `${p.name} `}link or username.` };
  if (v.length > 300) return { error: 'Links: at most 300 characters each.' };
  if (!/^https?:\/\//i.test(v)) {
    if (p.base && /^@?[\w.-]{1,80}$/.test(v) && !/^[\w-]+\.(com|net|org|co|ph|me|io)(\/|$)/i.test(v)) {
      v = p.base + v.replace(/^@/, '');
    } else if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(v)) {
      v = `https://${v}`;
    } else {
      return { error: p.base ? `“${v}” is not a ${p.name} username or web address.` : `“${v}” is not a web address.` };
    }
  }
  let url;
  try { url = new URL(v); } catch { return { error: `“${v}” is not a web address.` }; }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return { error: `“${v}” is not a web address.` };
  return { url: url.href };
}

// Posted rows (social_platform[], social_label[], social_url[]) -> { links } or { error, links }.
// Empty rows are ignored; links are always returned so a form can be shown again as typed.
function parseLinks(body) {
  const list = (k) => [].concat(body[k] ?? []).map((s) => String(s));
  const platforms = list('social_platform');
  const labels = list('social_label');
  const urls = list('social_url');
  const rows = platforms.map((platform, i) => ({ platform, label: (labels[i] || '').trim().slice(0, 40), url: (urls[i] || '').trim() }))
    .filter((r) => r.url || (r.platform === 'other' && r.label));
  if (rows.length > MAX_LINKS) return { error: `Please keep to ${MAX_LINKS} links or fewer.`, links: rows };
  const links = [];
  for (const row of rows) {
    if (row.platform === 'other' && !row.label) return { error: 'Please name the platform for each “Other” link.', links: rows };
    const n = normalizeLink(row.platform, row.url);
    if (n.error) return { error: n.error, links: rows };
    if (!links.some((l) => l.url === n.url)) links.push({ platform: row.platform, label: row.platform === 'other' ? row.label : '', url: n.url });
  }
  return { links };
}

// How a stored link is shown: platform name and a short handle or address.
function describeLink(link) {
  const p = PLATFORM[link.platform] || PLATFORM.other;
  const name = link.platform === 'other' ? link.label || 'Link' : p.name.replace('…', '');
  let shown = link.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  if (p.base && link.url.startsWith(p.base)) shown = `@${link.url.slice(p.base.length).replace(/\/$/, '')}`;
  return { name, shown, url: link.url };
}

const PROFILE_COLUMNS = ['display_name', 'nickname', 'email', 'phone', 'city', 'birthday', 'shirt_size', 'bio', 'interests', 'gear',
  'emergency_name', 'emergency_relation', 'emergency_phone'];

function loadLinks(db, userId) {
  return db.prepare('SELECT platform, label, url FROM member_links WHERE user_id = ? ORDER BY position, id').all(userId);
}

// Save profile fields and replace the member's links. Call inside a transaction.
function saveProfile(db, userId, data, links) {
  const sets = PROFILE_COLUMNS.map((c) => `${c} = ?`).join(', ');
  db.prepare(`UPDATE users SET ${sets} WHERE id = ?`).run(...PROFILE_COLUMNS.map((c) => (c === 'display_name' ? data[c] : data[c] || null)), userId);
  db.prepare('DELETE FROM member_links WHERE user_id = ?').run(userId);
  const add = db.prepare('INSERT INTO member_links (user_id, platform, label, url, position) VALUES (?, ?, ?, ?, ?)');
  links.forEach((l, i) => add.run(userId, l.platform, l.label || null, l.url, i));
}

// The values a form shows: from the database, or as just typed when saving failed.
function formValues(source) {
  const v = Object.fromEntries(PROFILE_COLUMNS.map((c) => [c, source[c] ?? '']));
  if (source.birth_month !== undefined) {
    v.birth_month = Number(source.birth_month) || '';
    v.birth_day = Number(source.birth_day) || '';
  } else {
    const [m, d] = String(source.birthday || '').split('-').map(Number);
    v.birth_month = m || '';
    v.birth_day = d || '';
  }
  // Numbers are shown as country + local number; as typed when saving failed.
  for (const key of ['phone', 'emergency_phone']) {
    const typed = source[`${key}_country`] !== undefined;
    const { country, number } = typed ? { country: source[`${key}_country`], number: v[key] } : phone.splitPhone(v[key]);
    v[`${key}_country`] = country;
    v[key] = number;
  }
  return v;
}

// [2015, 2016, 2017, 2019] -> '2015–2017, 2019'
function yearRanges(years) {
  const sorted = [...new Set(years.map(Number))].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i += 1) {
    let j = i;
    while (sorted[j + 1] === sorted[j] + 1) j += 1;
    parts.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j;
  }
  return parts.join(', ');
}

module.exports = {
  PLATFORMS, SHIRT_SIZES, MONTHS, MAX_LINKS,
  parseProfile, parseLinks, normalizeLink, describeLink, loadLinks, saveProfile, formValues,
  birthdayFrom, formatBirthday, yearRanges,
};
