// Phone numbers with a country code. Stored in one column as "+63 917 123 4567".
// Numbers saved before country codes existed (e.g. "0917 123 4567") are read as Philippine numbers.

// The Philippines first (the default), then the countries members are most likely to live in, A–Z.
const COUNTRIES = [
  ['PH', 'Philippines', '63'],
  ['AU', 'Australia', '61'],
  ['BH', 'Bahrain', '973'],
  ['BN', 'Brunei', '673'],
  ['KH', 'Cambodia', '855'],
  ['CA', 'Canada', '1'],
  ['CN', 'China', '86'],
  ['FR', 'France', '33'],
  ['DE', 'Germany', '49'],
  ['GU', 'Guam', '1'],
  ['HK', 'Hong Kong', '852'],
  ['IN', 'India', '91'],
  ['ID', 'Indonesia', '62'],
  ['IE', 'Ireland', '353'],
  ['IL', 'Israel', '972'],
  ['IT', 'Italy', '39'],
  ['JP', 'Japan', '81'],
  ['KW', 'Kuwait', '965'],
  ['MO', 'Macau', '853'],
  ['MY', 'Malaysia', '60'],
  ['NL', 'Netherlands', '31'],
  ['NZ', 'New Zealand', '64'],
  ['NO', 'Norway', '47'],
  ['OM', 'Oman', '968'],
  ['QA', 'Qatar', '974'],
  ['SA', 'Saudi Arabia', '966'],
  ['SG', 'Singapore', '65'],
  ['KR', 'South Korea', '82'],
  ['ES', 'Spain', '34'],
  ['SE', 'Sweden', '46'],
  ['CH', 'Switzerland', '41'],
  ['TW', 'Taiwan', '886'],
  ['TH', 'Thailand', '66'],
  ['AE', 'United Arab Emirates', '971'],
  ['GB', 'United Kingdom', '44'],
  ['US', 'United States', '1'],
  ['VN', 'Vietnam', '84'],
].map(([code, name, dial]) => ({ code, name, dial }));

const BY_CODE = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));
const DEFAULT = 'PH';
// Where two countries share a code (+1), a stored number is shown under the first of these.
const PREFERRED_FOR_DIAL = { 1: 'US' };
// Countries whose numbers keep their leading 0 after the country code.
const KEEPS_ZERO = new Set(['IT']);

// "+63 917 123 4567" -> { country: 'PH', number: '917 123 4567' }; legacy "0917…" -> PH as typed.
function splitPhone(stored, countryHint) {
  const v = String(stored || '').trim();
  if (!v) return { country: BY_CODE[countryHint] ? countryHint : DEFAULT, number: '' };
  const m = v.match(/^\+(\d{1,4})\s*(.*)$/);
  if (!m) return { country: DEFAULT, number: v };
  const digits = m[1] + m[2].replace(/\D/g, '');
  // Longest matching code wins (+852 before +85…).
  const match = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length).find((c) => digits.startsWith(c.dial));
  if (!match) return { country: DEFAULT, number: v };
  const country = countryHint && BY_CODE[countryHint]?.dial === match.dial ? countryHint : (PREFERRED_FOR_DIAL[match.dial] || match.code);
  const rest = m[1] === match.dial ? m[2] : v.slice(1 + match.dial.length).trim();
  return { country, number: rest.trim() };
}

// Country + typed number -> { value: '+63 917 123 4567' | '' } or { error }.
// A number typed with its own "+code" is kept as typed; a leading 0 (trunk prefix) is dropped.
function joinPhone(country, number, label = 'Mobile number') {
  let n = String(number || '').trim();
  if (!n) return { value: '' };
  if (!/^\+?[\d\s().-]+$/.test(n)) return { error: `${label}: use digits only (spaces and dashes are fine).` };
  const digitCount = n.replace(/\D/g, '').length;
  if (digitCount < 5 || digitCount > 15) return { error: `${label}: please check the number.` };
  if (n.startsWith('+')) return { value: n.replace(/\s+/g, ' ') };
  const c = BY_CODE[country] || BY_CODE[DEFAULT];
  if (!KEEPS_ZERO.has(c.code)) n = n.replace(/^0+/, '');
  return { value: `+${c.dial} ${n.replace(/\s+/g, ' ')}` };
}

module.exports = { COUNTRIES, DEFAULT, splitPhone, joinPhone };
