/**
 * Canvas Studio:
 * 1) Image resize / compress helper (keeps IndexedDB fast & small)
 * 2) Local fallback flat-lay polish (soft pure white studio canvas, matte finish, no watermark)
 * 3) Lookbook Cover Generator: Woven LINEN texture background,
 *    items scaled LARGE filling the frame,
 *    LEFT = Outerwear + Bottoms,
 *    RIGHT = Inner Top + Shoes + Hat/Scarf/Accessories,
 *    STRICTLY NO TEXT and NO MODEL.
 */

export function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

export async function compressImage(dataUrl, maxDim = 1080, quality = 0.86) {
  const img = await loadImage(dataUrl);
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Local fallback e-commerce flat-lay preview when no image-gen API key is configured.
 * Centers garment on soft pure white (#FCFCFC), applies gentle matte desaturation/lift,
 * removes bright background edge tint via soft luminance threshold if uniform.
 */
export async function buildLocalFlatlay(dataUrl, size = 768) {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Soft pure white matte background
  ctx.fillStyle = '#FCFCFB';
  ctx.fillRect(0, 0, size, size);

  // Subtle matte studio vignette
  const pad = Math.round(size * 0.08);
  const avail = size - pad * 2;
  const ratio = Math.min(avail / img.width, avail / img.height);
  const dw = Math.round(img.width * ratio);
  const dh = Math.round(img.height * ratio);
  const dx = Math.round((size - dw) / 2);
  const dy = Math.round((size - dh) / 2);

  // Extract pixel data to try gentle border-white cleanup
  const off = document.createElement('canvas');
  off.width = dw;
  off.height = dh;
  const octx = off.getContext('2d');
  octx.filter = 'contrast(0.96) saturate(0.93) brightness(1.03)';
  octx.drawImage(img, 0, 0, dw, dh);

  // Sample corners to see if it's already a light background
  const imgData = octx.getImageData(0, 0, dw, dh);
  const d = imgData.data;
  const sampleIdx = (x, y) => (y * dw + x) * 4;
  const corners = [
    sampleIdx(2, 2),
    sampleIdx(dw - 3, 2),
    sampleIdx(2, dh - 3),
    sampleIdx(dw - 3, dh - 3),
  ];
  const avgLum =
    corners.reduce((s, i) => s + (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114), 0) / 4;

  if (avgLum > 185) {
    // Gently pull near-background pixels toward soft pure white & alpha mask
    const br = corners.reduce((s, i) => s + d[i], 0) / 4;
    const bg = corners.reduce((s, i) => s + d[i + 1], 0) / 4;
    const bb = corners.reduce((s, i) => s + d[i + 2], 0) / 4;
    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
      if (dist < 30) {
        d[i + 3] = 0;
      } else if (dist < 48) {
        d[i + 3] = Math.round(((dist - 30) / 18) * 255);
      }
    }
    octx.putImageData(imgData, 0, 0);
  }

  // Draw soft ground shadow
  ctx.save();
  ctx.shadowColor = 'rgba(40, 34, 28, 0.10)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(off, dx, dy);
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * Draw realistic woven linen texture onto canvas context
 */
function paintLinenTexture(ctx, w, h) {
  ctx.fillStyle = '#E6DEC8';
  ctx.fillRect(0, 0, w, h);

  // Soft natural warm daylight gradient across linen
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#EDE6D4');
  grad.addColorStop(0.55, '#E4DAC2');
  grad.addColorStop(1, '#DCD0B6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine woven cross-hatch fibers
  ctx.save();
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(130, 112, 86, 0.06)' : 'rgba(255, 252, 245, 0.09)';
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 3) {
    ctx.fillStyle = x % 6 === 0 ? 'rgba(125, 108, 82, 0.055)' : 'rgba(255, 252, 245, 0.08)';
    ctx.fillRect(x, 0, 1, h);
  }
  // Subtle organic slub threads
  for (let i = 0; i < 420; i++) {
    const sx = (i * 197) % w;
    const sy = (i * 313) % h;
    const len = 18 + (i % 40);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(110, 92, 68, 0.045)' : 'rgba(255, 253, 246, 0.06)';
    if (i % 3 === 0) ctx.fillRect(sx, sy, len, 1);
    else ctx.fillRect(sx, sy, 1, len);
  }
  ctx.restore();
}

/**
 * Draw an item cutout cleanly onto the linen board (multiplies near-white studio BG into linen!)
 */
async function drawGarmentOnLinen(ctx, dataUrl, box, rotDeg = 0) {
  if (!dataUrl) return;
  let img;
  try {
    img = await loadImage(dataUrl);
  } catch {
    return;
  }
  const pad = 4;
  const maxW = box.w - pad * 2;
  const maxH = box.h - pad * 2;
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((rotDeg * Math.PI) / 180);

  // Use offscreen canvas to turn pure white edges transparent so garment rests directly on linen
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.round(dw));
  off.height = Math.max(1, Math.round(dh));
  const octx = off.getContext('2d');
  octx.drawImage(img, 0, 0, off.width, off.height);
  try {
    const id = octx.getImageData(0, 0, off.width, off.height);
    const p = id.data;
    // Strip pure white studio flatlay background smoothly
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      if (r > 238 && g > 238 && b > 236 && sat < 18) {
        p[i + 3] = 0;
      } else if (r > 224 && g > 224 && b > 222 && sat < 20) {
        const lum = (r + g + b) / 3;
        p[i + 3] = Math.round(((242 - lum) / 18) * 255);
      }
    }
    octx.putImageData(id, 0, 0);
  } catch {
    // Ignore CORS taint if any
  }

  ctx.shadowColor = 'rgba(55, 42, 28, 0.24)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 9;
  ctx.drawImage(off, -off.width / 2, -off.height / 2);
  ctx.restore();
}

/**
 * Generates the Lookbook Cover Image (3:4 portrait, 900x1200):
 * - Linen background
 * - Items LARGE & filling frame
 * - LEFT column: Outerwear (top-left) + Bottoms/Pants (bottom-left)
 * - RIGHT column: Inner Top (top-right) + Shoes (lower-right) + Accessories (optional accent)
 * - STRICTLY NO TEXT, NO LABELS, NO MODEL
 */
export async function generateLookbookLinenCover({ outerwear, bottom, top, shoes, accessories = [] }) {
  const W = 900;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  paintLinenTexture(ctx, W, H);

  const outerSrc = outerwear?.flatlayUrl || outerwear?.originalUrl || null;
  const bottomSrc = bottom?.flatlayUrl || bottom?.originalUrl || null;
  const topSrc = top?.flatlayUrl || top?.originalUrl || null;
  const shoesSrc = shoes?.flatlayUrl || shoes?.originalUrl || null;

  // LEFT side: Outerwear + Bottoms (large, filling frame)
  if (outerSrc && bottomSrc) {
    await drawGarmentOnLinen(ctx, outerSrc, { x: 18, y: 24, w: 455, h: 585 }, -2.2);
    await drawGarmentOnLinen(ctx, bottomSrc, { x: 26, y: 550, w: 440, h: 635 }, 1.6);
  } else if (outerSrc) {
    await drawGarmentOnLinen(ctx, outerSrc, { x: 18, y: 120, w: 455, h: 900 }, -1.5);
  } else if (bottomSrc) {
    await drawGarmentOnLinen(ctx, bottomSrc, { x: 24, y: 90, w: 445, h: 1020 }, 1.2);
  }

  // RIGHT side: Inner Top + Accessories + Shoes (large, filling frame)
  const hasAcc = accessories && accessories.length > 0 && accessories.some((a) => a?.flatlayUrl || a?.originalUrl);
  if (topSrc) {
    await drawGarmentOnLinen(ctx, topSrc, { x: 430, y: 36, w: 455, h: hasAcc ? 520 : 620 }, 2.0);
  }
  if (hasAcc) {
    const acc = accessories.find((a) => a?.flatlayUrl || a?.originalUrl);
    await drawGarmentOnLinen(
      ctx,
      acc.flatlayUrl || acc.originalUrl,
      { x: 465, y: 515, w: 390, h: 270 },
      -4
    );
  }
  if (shoesSrc) {
    await drawGarmentOnLinen(ctx, shoesSrc, { x: 442, y: hasAcc ? 745 : 645, w: 440, h: hasAcc ? 425 : 515 }, -2.5);
  }

  // If no outerwear and no bottom (rare edge case), still keep items centered nicely
  return canvas.toDataURL('image/jpeg', 0.9);
}

/**
 * Resize an image down to a base64 payload (no prefix) for LLM / image APIs
 */
export async function toInlineBase64(dataUrl, maxDim = 960, quality = 0.85) {
  const compressed = await compressImage(dataUrl, maxDim, quality);
  const [meta, data] = compressed.split(',');
  const mimeMatch = meta.match(/data:([^;]+);base64/);
  return {
    mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
    data,
    dataUrl: compressed,
  };
}
