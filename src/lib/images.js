const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { readExposure } = require('./exposure');

// The server is small (shared, 1 GB): one image at a time, no libvips cache.
sharp.concurrency(1);
sharp.cache(false);

const DISPLAY_MAX = 1600; // long edge of the copy guests can see largest
const THUMB_MAX = 800;    // long edge of the grid copy
const MIN_LONG_EDGE = 1000;
const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'tiff']);

class ImageError extends Error {}

function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

// A small, quiet credit in the corner of the large copy.
function watermarkSvg(width, height, text) {
  const size = Math.max(12, Math.round(width / 85));
  const pad = Math.round(size * 1.2);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <style>text { font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif; font-size: ${size}px; letter-spacing: .04em; }</style>
    <text x="${width - pad + 1}" y="${height - pad + 1}" text-anchor="end" fill="rgba(0,0,0,.35)">${escapeXml(text)}</text>
    <text x="${width - pad}" y="${height - pad}" text-anchor="end" fill="rgba(255,255,255,.62)">${escapeXml(text)}</text>
  </svg>`);
}

// Uploads are processed one after another so two members uploading at once cannot run the
// server out of memory.
let queue = Promise.resolve();
function enqueue(job) {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

/**
 * Turns an uploaded file into the two copies the site serves, and keeps nothing else:
 * - the original never touches the disk;
 * - all metadata (camera serial, GPS location) is removed from the files; only aperture,
 *   shutter speed and ISO are read out first and returned;
 * - the large copy is limited to 1600px and carries a small credit line.
 */
function processUpload(buffer, { uploadsDir, credit, watermark = true }) {
  return enqueue(async () => {
    let meta;
    try {
      meta = await sharp(buffer, { limitInputPixels: 120e6 }).metadata();
    } catch {
      throw new ImageError('That file is not an image we can read. Please upload a JPEG, PNG or WebP file.');
    }
    if (!ACCEPTED.has(meta.format)) {
      throw new ImageError('Please upload a JPEG, PNG or WebP file. (HEIC photos from iPhones: export or share them as JPEG first.)');
    }
    const rotated = (meta.orientation || 1) >= 5;
    const w = rotated ? meta.height : meta.width;
    const h = rotated ? meta.width : meta.height;
    if (Math.max(w, h) < MIN_LONG_EDGE) {
      throw new ImageError(`The photo is too small (${w}×${h}). Please upload one at least ${MIN_LONG_EDGE}px on its longest side.`);
    }

    const dir = path.join(uploadsDir, 'photos');
    fs.mkdirSync(dir, { recursive: true });
    const id = crypto.randomBytes(12).toString('hex');
    const displayKey = `photos/${id}.webp`;
    const thumbKey = `photos/${id}-t.webp`;

    const base = () => sharp(buffer, { limitInputPixels: 120e6 }).rotate();

    const display = await base()
      .resize({ width: DISPLAY_MAX, height: DISPLAY_MAX, fit: 'inside', withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });
    let displayPipeline = sharp(display.data);
    if (watermark && credit) {
      displayPipeline = displayPipeline.composite([{ input: watermarkSvg(display.info.width, display.info.height, credit) }]);
    }
    const displayInfo = await displayPipeline.webp({ quality: 82 }).toFile(path.join(uploadsDir, displayKey));

    const thumbInfo = await base()
      .resize({ width: THUMB_MAX, height: THUMB_MAX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path.join(uploadsDir, thumbKey));

    return {
      ...readExposure(meta.exif),
      displayKey,
      thumbKey,
      width: displayInfo.width,
      height: displayInfo.height,
      bytes: displayInfo.size + thumbInfo.size,
    };
  });
}

// A picture for an announcement or activity (a poster, a venue, last year's group shot).
// Resized to 1600px at most, metadata removed, no credit line; the original is not kept.
const POST_MIN_LONG_EDGE = 600;
function processPostImage(buffer, { uploadsDir }) {
  return enqueue(async () => {
    let meta;
    try {
      meta = await sharp(buffer, { limitInputPixels: 120e6 }).metadata();
    } catch {
      throw new ImageError('That file is not an image we can read. Please upload a JPEG, PNG or WebP file.');
    }
    if (!ACCEPTED.has(meta.format)) throw new ImageError('Please upload a JPEG, PNG or WebP picture.');
    const rotated = (meta.orientation || 1) >= 5;
    const w = rotated ? meta.height : meta.width;
    const h = rotated ? meta.width : meta.height;
    if (Math.max(w, h) < POST_MIN_LONG_EDGE) {
      throw new ImageError(`The picture is too small (${w}×${h}). Please use one at least ${POST_MIN_LONG_EDGE}px on its longest side.`);
    }
    const dir = path.join(uploadsDir, 'posts');
    fs.mkdirSync(dir, { recursive: true });
    const key = `posts/${crypto.randomBytes(12).toString('hex')}.webp`;
    await sharp(buffer, { limitInputPixels: 120e6 }).rotate()
      .resize({ width: DISPLAY_MAX, height: DISPLAY_MAX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(path.join(uploadsDir, key));
    return key;
  });
}

// A partner's or sponsor's logo: transparency kept, at most 800×400, metadata removed.
// SVG logos are drawn once into a picture (the SVG file itself is never served).
const LOGO_ACCEPTED = new Set([...ACCEPTED, 'svg', 'gif']);
function processLogo(buffer, { uploadsDir }) {
  return enqueue(async () => {
    let meta;
    try {
      meta = await sharp(buffer, { limitInputPixels: 120e6, density: 300 }).metadata();
    } catch {
      throw new ImageError('That file is not an image we can read. Please upload a PNG, SVG, JPEG or WebP logo.');
    }
    if (!LOGO_ACCEPTED.has(meta.format)) throw new ImageError('Please upload a PNG, SVG, JPEG or WebP logo.');
    if (Math.max(meta.width || 0, meta.height || 0) < 120) {
      throw new ImageError(`The logo is too small (${meta.width}×${meta.height}). Please use one at least 120px wide.`);
    }
    const dir = path.join(uploadsDir, 'logos');
    fs.mkdirSync(dir, { recursive: true });
    const key = `logos/${crypto.randomBytes(12).toString('hex')}.webp`;
    // Empty margins around the logo are trimmed so all logos sit at a similar size.
    const out = (trim) => {
      let img = sharp(buffer, { limitInputPixels: 120e6, density: 300 }).rotate();
      if (trim) img = img.trim({ threshold: 12 });
      return img.resize({ width: 800, height: 400, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90, alphaQuality: 100 })
        .toFile(path.join(uploadsDir, key));
    };
    await out(true).catch(() => out(false));
    return key;
  });
}

function removeFiles(uploadsDir, keys) {
  for (const key of keys) {
    if (!key || key.includes('..')) continue;
    fs.rm(path.join(uploadsDir, key), { force: true }, () => {});
  }
}

module.exports = { processUpload, processPostImage, processLogo, removeFiles, ImageError, DISPLAY_MAX, THUMB_MAX, MIN_LONG_EDGE };
