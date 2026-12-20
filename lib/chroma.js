const sharp = require('sharp');

/**
 * Remove a flat neon-magenta (#FF00FF) studio background with border flood-fill,
 * enclosed pure-magenta hole removal, edge feathering, and magenta spill suppression
 * so fluffy felt, fur, and knit edges look clean on dark winter scenes.
 */
async function removeMagentaBackground(inputBufferOrPath, options = {}) {
  const { maxDimension = 900, trimPadding = 12 } = options;

  const { data, info } = await sharp(inputBufferOrPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const total = width * height;
  const rgba = Buffer.from(data);

  // Measure "magentaness": high R & B, low G, and R/B relatively balanced
  function magentaScore(r, g, b) {
    const minRB = r < b ? r : b;
    const diffRB = Math.abs(r - b);
    return minRB - g - diffRB * 0.45;
  }

  // 1. Flood-fill from outer border for outer background
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  function trySeed(idx) {
    if (isBg[idx]) return;
    const p = idx * 4;
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    if (magentaScore(r, g, b) > 55 && r > 130 && b > 130 && g < 165) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  }

  for (let x = 0; x < width; x++) {
    trySeed(x);
    trySeed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    trySeed(y * width);
    trySeed(y * width + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0) trySeed(idx - 1);
    if (x < width - 1) trySeed(idx + 1);
    if (y > 0) trySeed(idx - width);
    if (y < height - 1) trySeed(idx + width);
  }

  // 2. Also remove interior enclosed holes (e.g., crown arches, sleigh runners, between legs)
  // using a strict pure neon-magenta seed + local flood-fill
  head = 0;
  tail = 0;
  for (let idx = 0; idx < total; idx++) {
    if (isBg[idx]) continue;
    const p = idx * 4;
    const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
    if (r > 210 && b > 210 && g < 65 && Math.abs(r - b) < 35) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  }
  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx - x) / width;
    const neighbors = [];
    if (x > 0) neighbors.push(idx - 1);
    if (x < width - 1) neighbors.push(idx + 1);
    if (y > 0) neighbors.push(idx - width);
    if (y < height - 1) neighbors.push(idx + width);
    for (const n of neighbors) {
      if (isBg[n]) continue;
      const p = n * 4;
      const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2];
      if (magentaScore(r, g, b) > 75 && r > 145 && b > 145 && g < 145) {
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // 3. Compute distance to background (0..3 px) for soft edge alpha & despill
  const dist = new Uint8Array(total);
  dist.fill(255);
  for (let i = 0; i < total; i++) {
    if (isBg[i]) dist[i] = 0;
  }

  for (let step = 1; step <= 4; step++) {
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = row + x;
        if (dist[idx] !== 255) continue;
        if (
          dist[idx - 1] === step - 1 ||
          dist[idx + 1] === step - 1 ||
          dist[idx - width] === step - 1 ||
          dist[idx + width] === step - 1
        ) {
          dist[idx] = step;
        }
      }
    }
  }

  // 4. Apply alpha + magenta despill on fringe pixels
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (isBg[i]) {
      rgba[p] = 0;
      rgba[p + 1] = 0;
      rgba[p + 2] = 0;
      rgba[p + 3] = 0;
      continue;
    }

    const d = dist[i];
    if (d <= 4) {
      let r = rgba[p];
      let g = rgba[p + 1];
      let b = rgba[p + 2];
      const score = magentaScore(r, g, b);

      // Soften semi-magenta boundary pixels
      if (d === 1 && score > 15) {
        const alphaFactor = Math.max(0, Math.min(1, 1 - (score - 10) / 65));
        rgba[p + 3] = Math.round(255 * alphaFactor);
      } else if (d === 2 && score > 30) {
        const alphaFactor = Math.max(0.2, Math.min(1, 1 - (score - 25) / 70));
        rgba[p + 3] = Math.round(255 * alphaFactor);
      }

      // Despill: pull excess pink/magenta back toward neutral/warm tone
      if (score > 0 && b > g + 8) {
        const spillStrength = d === 1 ? 1.0 : d === 2 ? 0.85 : d === 3 ? 0.55 : 0.3;
        const targetB = Math.min(b, g + (r > g ? Math.max(0, (r - g) * 0.25) : 0));
        b = Math.round(b - (b - targetB) * spillStrength);
        // If pixel was nearly white with magenta tint (fur/snow), lift green slightly to stay warm white
        if (r > 150 && g > 80 && score > 12) {
          g = Math.min(255, Math.round(g + score * 0.28 * spillStrength));
          r = Math.min(255, Math.round(r - score * 0.12 * spillStrength));
        } else if (score > 18) {
          r = Math.max(0, Math.round(r - score * 0.25 * spillStrength));
        }
        rgba[p] = r;
        rgba[p + 1] = g;
        rgba[p + 2] = b;
      }
    }
  }

  // Find tight bounding box of opaque pixels so we trim cleanly with uniform padding
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (rgba[(row + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  let pipeline = sharp(rgba, { raw: { width, height, channels: 4 } });

  if (maxX > minX && maxY > minY) {
    const left = Math.max(0, minX - trimPadding);
    const top = Math.max(0, minY - trimPadding);
    const extractW = Math.min(width - left, maxX - minX + 1 + trimPadding * 2);
    const extractH = Math.min(height - top, maxY - minY + 1 + trimPadding * 2);
    pipeline = pipeline.extract({ left, top, width: extractW, height: extractH });
  }

  if (maxDimension) {
    pipeline = pipeline.resize({
      width: maxDimension,
      height: maxDimension,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  return pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
}

module.exports = { removeMagentaBackground };
