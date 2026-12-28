/* ============================================================================
   Handcrafted Dimensional Christmas Ornament Renderer (21 Templates, $0.00)
   - 14 Festive handcrafted templates + 7 Tasteful Memorial templates
   - Curved specular glass reflections, turned wood grain, snow-globe dome,
     royal icing, brushed brass caps, satin ribbons, and natural portrait masking
     (NEVER flat rectangular photos pasted onto circles!)
   - Also composites local 300-DPI Tree Keepsake Photos & Printable Ornament Cards.
   ============================================================================ */
(function () {
  const imageCache = new Map();

  function loadImage(src) {
    if (!src) return Promise.resolve(null);
    if (imageCache.has(src)) return imageCache.get(src);
    const p = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    imageCache.set(src, p);
    return p;
  }

  function adjustColor(hex, amt) {
    const clean = String(hex || '#b91c2c').replace('#', '');
    if (clean.length !== 6) return hex;
    const num = parseInt(clean, 16);
    const r = Math.max(0, Math.min(255, ((num >> 16) & 0xff) + amt));
    const g = Math.max(0, Math.min(255, ((num >> 8) & 0xff) + amt));
    const b = Math.max(0, Math.min(255, (num & 0xff) + amt));
    return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
  }

  function hexToRgba(hex, alpha = 1) {
    const clean = String(hex || '#b91c2c').replace('#', '');
    if (clean.length !== 6) return `rgba(185,28,44,${alpha})`;
    const num = parseInt(clean, 16);
    return `rgba(${(num >> 16) & 0xff},${(num >> 8) & 0xff},${num & 0xff},${alpha})`;
  }

  function drawStarPath(ctx, cx, cy, outerR, innerR, points = 5) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (Math.PI * i) / points - Math.PI / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function drawHeartPath(ctx, cx, cy, size) {
    ctx.beginPath();
    const topY = cy - size * 0.36;
    ctx.moveTo(cx, cy + size * 0.72);
    ctx.bezierCurveTo(cx - size * 1.15, cy + size * 0.14, cx - size * 0.98, topY - size * 0.45, cx, topY + size * 0.16);
    ctx.bezierCurveTo(cx + size * 0.98, topY - size * 0.45, cx + size * 1.15, cy + size * 0.14, cx, cy + size * 0.72);
    ctx.closePath();
  }

  function drawShamrockPath(ctx, cx, cy, r) {
    ctx.beginPath();
    const lobes = [
      { ax: cx, ay: cy - r * 0.36, rad: r * 0.48 },
      { ax: cx - r * 0.38, ay: cy + r * 0.14, rad: r * 0.46 },
      { ax: cx + r * 0.38, ay: cy + r * 0.14, rad: r * 0.46 },
    ];
    lobes.forEach((l) => {
      ctx.moveTo(l.ax + l.rad, l.ay);
      ctx.arc(l.ax, l.ay, l.rad, 0, Math.PI * 2);
    });
  }

  function drawBellPath(ctx, cx, cy, r) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.85);
    ctx.bezierCurveTo(cx + r * 0.62, cy - r * 0.82, cx + r * 0.62, cy + r * 0.12, cx + r * 0.92, cy + r * 0.62);
    ctx.quadraticCurveTo(cx, cy + r * 0.88, cx - r * 0.92, cy + r * 0.62);
    ctx.bezierCurveTo(cx - r * 0.62, cy + r * 0.12, cx - r * 0.62, cy - r * 0.82, cx, cy - r * 0.85);
    ctx.closePath();
  }

  function drawStockingPath(ctx, cx, cy, r) {
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.34, cy - r * 0.72);
    ctx.lineTo(cx + r * 0.38, cy - r * 0.72);
    ctx.lineTo(cx + r * 0.34, cy + r * 0.15);
    ctx.quadraticCurveTo(cx + r * 0.34, cy + r * 0.78, cx - r * 0.36, cy + r * 0.78);
    ctx.bezierCurveTo(cx - r * 0.88, cy + r * 0.78, cx - r * 0.96, cy + r * 0.25, cx - r * 0.44, cy + r * 0.15);
    ctx.lineTo(cx - r * 0.34, cy - r * 0.72);
    ctx.closePath();
  }

  function drawBrassCapAndRibbon(ctx, cx, capY, scale, ribbonColor, isMemorial) {
    ctx.save();
    // Woven satin/gold hanging loop
    ctx.strokeStyle = isMemorial ? '#e6cc8a' : ribbonColor || '#e8bd5a';
    ctx.lineWidth = Math.max(2, 4.2 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 8 * scale, capY - 2 * scale);
    ctx.bezierCurveTo(cx - 20 * scale, capY - 38 * scale, cx + 20 * scale, capY - 38 * scale, cx + 8 * scale, capY - 2 * scale);
    ctx.stroke();

    // Fine shimmer highlight on ribbon
    ctx.strokeStyle = 'rgba(255,250,235,0.45)';
    ctx.lineWidth = Math.max(1, 1.4 * scale);
    ctx.beginPath();
    ctx.moveTo(cx - 5 * scale, capY - 6 * scale);
    ctx.bezierCurveTo(cx - 14 * scale, capY - 32 * scale, cx + 8 * scale, capY - 32 * scale, cx + 4 * scale, capY - 8 * scale);
    ctx.stroke();

    // Small satin bow at top for festive ornaments
    if (!isMemorial) {
      const bowCol = ribbonColor || '#c92635';
      ctx.fillStyle = bowCol;
      ctx.beginPath();
      ctx.ellipse(cx - 13 * scale, capY - 2 * scale, 12 * scale, 6 * scale, -0.35, 0, Math.PI * 2);
      ctx.ellipse(cx + 13 * scale, capY - 2 * scale, 12 * scale, 6 * scale, 0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,244,214,0.45)';
      ctx.lineWidth = 1.2 * scale;
      ctx.stroke();
      ctx.fillStyle = adjustColor(bowCol, 28);
      ctx.beginPath();
      ctx.arc(cx, capY - 2 * scale, 4.5 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Antique scalloped brass cap
    const capW = 28 * scale;
    const capH = 14 * scale;
    const grad = ctx.createLinearGradient(cx - capW / 2, capY, cx + capW / 2, capY);
    grad.addColorStop(0, '#996e24');
    grad.addColorStop(0.28, '#f4d98c');
    grad.addColorStop(0.55, '#d6a444');
    grad.addColorStop(0.82, '#fae4a4');
    grad.addColorStop(1, '#855c1a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(cx - capW / 2, capY - 1 * scale, capW, capH, 4 * scale);
    ctx.fill();
    ctx.strokeStyle = 'rgba(84,52,12,0.55)';
    ctx.lineWidth = 1 * scale;
    ctx.stroke();

    // Brass eyelet ring
    ctx.strokeStyle = '#f2d37c';
    ctx.lineWidth = 2.4 * scale;
    ctx.beginPath();
    ctx.arc(cx, capY - 4 * scale, 5.5 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPatternOverlay(ctx, cx, cy, r, pattern, accentHex, scale) {
    ctx.save();
    const acc = accentHex || '#f4d582';
    if (pattern === 'sparkle') {
      ctx.fillStyle = hexToRgba(acc, 0.55);
      const pts = [
        [-0.55, -0.35, 3.2],
        [0.52, -0.42, 2.8],
        [-0.6, 0.32, 2.6],
        [0.58, 0.28, 3.4],
        [0.05, -0.68, 2.6],
        [-0.25, 0.65, 2.4],
        [0.32, 0.62, 2.2],
      ];
      pts.forEach(([px, py, rad]) => {
        drawStarPath(ctx, cx + px * r, cy + py * r, rad * 2.1 * scale, rad * 0.8 * scale, 4);
        ctx.fill();
      });
    } else if (pattern === 'stripes') {
      ctx.strokeStyle = hexToRgba(acc, 0.36);
      ctx.lineWidth = 9 * scale;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 26 * scale - r, cy - r);
        ctx.lineTo(cx + i * 26 * scale + r, cy + r);
        ctx.stroke();
      }
    } else if (pattern === 'plaid') {
      ctx.strokeStyle = hexToRgba(acc, 0.28);
      ctx.lineWidth = 6 * scale;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 26 * scale, cy - r);
        ctx.lineTo(cx + i * 26 * scale, cy + r);
        ctx.moveTo(cx - r, cy + i * 26 * scale);
        ctx.lineTo(cx + r, cy + i * 26 * scale);
        ctx.stroke();
      }
    } else if (pattern === 'snowflakes') {
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      const dots = [
        [-0.55, -0.38, 3],
        [0.48, -0.5, 2.4],
        [-0.45, 0.45, 2.6],
        [0.55, 0.38, 3.1],
        [0.0, -0.72, 2.5],
        [-0.68, 0.04, 2.2],
        [0.68, -0.05, 2.5],
        [0.24, 0.68, 2.2],
      ];
      dots.forEach(([px, py, rad]) => {
        ctx.beginPath();
        ctx.arc(cx + px * r, cy + py * r, rad * scale, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (pattern === 'holly') {
      // Delicate holly sprig accents at bottom rim
      const hy = cy + r * 0.68;
      ctx.fillStyle = '#1b6d3f';
      ctx.beginPath();
      ctx.ellipse(cx - 16 * scale, hy, 12 * scale, 5.5 * scale, -0.4, 0, Math.PI * 2);
      ctx.ellipse(cx + 16 * scale, hy, 12 * scale, 5.5 * scale, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#d42735';
      [-4, 4, 0].forEach((bx, idx) => {
        ctx.beginPath();
        ctx.arc(cx + bx * scale, hy + (idx === 2 ? -3.5 : 1) * scale, 3.4 * scale, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (pattern === 'knit') {
      ctx.strokeStyle = hexToRgba(acc, 0.32);
      ctx.lineWidth = 2.2 * scale;
      for (let row = -3; row <= 3; row++) {
        const y = cy + row * 18 * scale;
        ctx.beginPath();
        for (let col = -4; col <= 4; col++) {
          const x = cx + col * 18 * scale;
          ctx.moveTo(x - 6 * scale, y - 4 * scale);
          ctx.lineTo(x, y + 4 * scale);
          ctx.lineTo(x + 6 * scale, y - 4 * scale);
        }
        ctx.stroke();
      }
    } else if (pattern === 'icing') {
      ctx.strokeStyle = 'rgba(255,248,236,0.85)';
      ctx.lineWidth = 4 * scale;
      ctx.setLineDash([7 * scale, 6 * scale]);
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (pattern === 'soft-glow') {
      const g = ctx.createRadialGradient(cx, cy - r * 0.1, r * 0.05, cx, cy, r * 0.95);
      g.addColorStop(0, 'rgba(255,248,220,0.42)');
      g.addColorStop(0.6, 'rgba(244,210,130,0.12)');
      g.addColorStop(1, 'rgba(255,248,220,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    } else if (pattern === 'gold-rim') {
      ctx.strokeStyle = hexToRgba(acc, 0.72);
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draw naturally framed circular/oval portrait inside an ornament window
   * (Automatically centers faces/miniatures cleanly with beveled gold bezel & glass shine — NEVER a flat square!)
   */
  function drawFramedPortrait(ctx, img, cx, cy, rx, ry, opts = {}) {
    const scale = opts.scale || 1;
    const isMemorial = Boolean(opts.isMemorial);
    const isMiniature = opts.photoSourceType === 'character';
    ctx.save();

    // Recessed warm velvet backdrop behind portrait (gorgeous for transparent miniatures!)
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.clip();

    const bgGrad = ctx.createRadialGradient(cx, cy - ry * 0.25, rx * 0.1, cx, cy, Math.max(rx, ry) * 1.1);
    if (isMemorial) {
      bgGrad.addColorStop(0, '#fff9ec');
      bgGrad.addColorStop(1, '#dfd0b2');
    } else {
      bgGrad.addColorStop(0, '#2a4a6e');
      bgGrad.addColorStop(1, '#122238');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);

    if (img && img.naturalWidth > 0) {
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      if (isMiniature) {
        // Transparent miniature sprites: show head + upper body naturally framed inside cameo!
        const drawH = ry * 2.55;
        const drawW = drawH * (iw / Math.max(1, ih));
        ctx.drawImage(img, cx - drawW / 2, cy - ry * 0.92, drawW, drawH);
      } else {
        // Real uploaded family photo: smart cover crop slightly biased toward upper third (faces!)
        const boxW = rx * 2;
        const boxH = ry * 2;
        const ir = iw / Math.max(1, ih);
        const br = boxW / Math.max(1, boxH);
        let dw = boxW;
        let dh = boxH;
        let dx = cx - rx;
        let dy = cy - ry;
        if (ir > br) {
          dw = boxH * ir;
          dx = cx - dw / 2;
        } else {
          dh = boxW / ir;
          dy = cy - ry - (dh - boxH) * 0.25;
        }
        ctx.drawImage(img, dx, dy, dw, dh);
      }
      // Subtle heirloom vignette inside portrait rim
      const vig = ctx.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.55, cx, cy, Math.max(rx, ry));
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, isMemorial ? 'rgba(92,68,32,0.22)' : 'rgba(10,16,30,0.28)');
      ctx.fillStyle = vig;
      ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
    }

    // Curved glass glint across cameo
    const gloss = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx * 0.4, cy + ry * 0.3);
    gloss.addColorStop(0, 'rgba(255,255,255,0.34)');
    gloss.addColorStop(0.42, 'rgba(255,255,255,0.08)');
    gloss.addColorStop(0.55, 'rgba(255,255,255,0)');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.16, cy - ry * 0.28, rx * 0.78, ry * 0.52, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Beveled antique-gold bezel ring around portrait
    ctx.save();
    const rimGrad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
    rimGrad.addColorStop(0, '#fae5a7');
    rimGrad.addColorStop(0.45, '#c99738');
    rimGrad.addColorStop(0.85, '#f5db8e');
    rimGrad.addColorStop(1, '#8c621b');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = Math.max(2, 4.2 * scale);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 1 * scale, ry + 1 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawGlassSpecularArc(ctx, cx, cy, r, scale, opacity = 0.55) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${opacity})`;
    ctx.lineWidth = Math.max(2, 5.5 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.76, Math.PI * 1.12, Math.PI * 1.44);
    ctx.stroke();

    ctx.fillStyle = `rgba(255,255,255,${opacity * 0.7})`;
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.34, cy - r * 0.38, r * 0.14, r * 0.08, -0.65, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawMonogramOrMotif(ctx, ornament, cx, cy, r, scale) {
    const tpl = ornament.templateId || 'glass-ball';
    const isMem = Boolean(ornament.isMemorial);
    ctx.save();

    if (tpl === 'memorial-candle') {
      // Gently glowing tapered ivory candle
      const cw = r * 0.32;
      const ch = r * 0.76;
      const glow = ctx.createRadialGradient(cx, cy - r * 0.34, 2, cx, cy - r * 0.32, r * 0.62);
      glow.addColorStop(0, 'rgba(255,232,150,0.85)');
      glow.addColorStop(0.45, 'rgba(255,198,92,0.28)');
      glow.addColorStop(1, 'rgba(255,198,92,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.32, r * 0.62, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#fff9ee';
      ctx.strokeStyle = '#d7c39a';
      ctx.lineWidth = 1.5 * scale;
      ctx.beginPath();
      ctx.roundRect(cx - cw / 2, cy - r * 0.14, cw, ch, 5 * scale);
      ctx.fill();
      ctx.stroke();

      // Flame
      ctx.fillStyle = '#ffbe44';
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.56);
      ctx.quadraticCurveTo(cx + r * 0.16, cy - r * 0.25, cx, cy - r * 0.15);
      ctx.quadraticCurveTo(cx - r * 0.16, cy - r * 0.25, cx, cy - r * 0.56);
      ctx.fill();
      ctx.fillStyle = '#fff9d6';
      ctx.beginPath();
      ctx.ellipse(cx, cy - r * 0.29, r * 0.045, r * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (tpl === 'memorial-angel') {
      // Porcelain angel silhouette with golden wings & halo
      ctx.strokeStyle = '#d8ae4e';
      ctx.lineWidth = 2.4 * scale;
      ctx.beginPath();
      ctx.ellipse(cx, cy - r * 0.54, r * 0.2, r * 0.06, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Wings
      ctx.fillStyle = 'rgba(232,197,112,0.58)';
      ctx.beginPath();
      ctx.ellipse(cx - r * 0.32, cy - r * 0.06, r * 0.28, r * 0.14, -0.5, 0, Math.PI * 2);
      ctx.ellipse(cx + r * 0.32, cy - r * 0.06, r * 0.28, r * 0.14, 0.5, 0, Math.PI * 2);
      ctx.fill();
      // Head & gown
      ctx.fillStyle = '#fffbf2';
      ctx.strokeStyle = '#cfab59';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.32, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.16);
      ctx.lineTo(cx + r * 0.32, cy + r * 0.54);
      ctx.quadraticCurveTo(cx, cy + r * 0.64, cx - r * 0.32, cy + r * 0.54);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (tpl === 'memorial-feather') {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.48);
      const grad = ctx.createLinearGradient(-r * 0.5, 0, r * 0.5, 0);
      grad.addColorStop(0, '#fffdf7');
      grad.addColorStop(0.55, '#f0e2be');
      grad.addColorStop(1, '#d9b562');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-r * 0.62, 0);
      ctx.quadraticCurveTo(-r * 0.1, -r * 0.34, r * 0.58, -r * 0.06);
      ctx.quadraticCurveTo(r * 0.05, r * 0.32, -r * 0.62, 0);
      ctx.fill();
      ctx.strokeStyle = '#c59c44';
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, 2 * scale);
      ctx.quadraticCurveTo(0, -2 * scale, r * 0.54, -4 * scale);
      ctx.stroke();
      ctx.restore();
      ctx.restore();
      return;
    }

    if (tpl === 'snowflake') {
      ctx.strokeStyle = '#eff8ff';
      ctx.lineWidth = Math.max(2, 3.2 * scale);
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const x2 = cx + Math.cos(a) * r * 0.72;
        const y2 = cy + Math.sin(a) * r * 0.72;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(x2, y2);
        const mx = cx + Math.cos(a) * r * 0.44;
        const my = cy + Math.sin(a) * r * 0.44;
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(a + 0.65) * r * 0.2, my + Math.sin(a + 0.65) * r * 0.2);
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + Math.cos(a - 0.65) * r * 0.2, my + Math.sin(a - 0.65) * r * 0.2);
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    // Elegant heirloom monogram initial + year when no photo is attached
    const baseHex = String(ornament.colorHex || '').replace('#', '');
    let isLightBg = isMem;
    if (baseHex.length === 6) {
      const n = parseInt(baseHex, 16);
      const lum = 0.299 * ((n >> 16) & 0xff) + 0.587 * ((n >> 8) & 0xff) + 0.114 * (n & 0xff);
      if (lum > 170) isLightBg = true;
    }
    const initials = String(ornament.title || ornament.creatorName || 'L')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase())
      .join('');
    ctx.fillStyle = isLightBg ? '#6c4916' : '#fff7e3';
    ctx.font = `bold ${Math.round(r * 0.68)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = isLightBg ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 4 * scale;
    ctx.fillText(initials || '🎄', cx, cy - r * 0.06);

    if (ornament.year) {
      ctx.font = `bold ${Math.round(r * 0.26)}px sans-serif`;
      ctx.fillStyle = isLightBg ? '#916724' : '#fae09e';
      ctx.fillText(String(ornament.year), cx, cy + r * 0.44);
    }
    ctx.restore();
  }

  /**
   * Paint any of the 21 handcrafted ornaments onto a 2D canvas.
   */
  async function renderOrnamentToCanvas(canvas, ornament = {}, opts = {}) {
    if (!canvas) return;
    const width = opts.width || 220;
    const height = opts.height || 260;
    const dpr = Math.min(2, opts.dpr || (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const scale = width / 220;
    const cx = width / 2;
    const cy = height * 0.55;
    const r = width * 0.36;
    const tpl = ornament.templateId || 'glass-ball';
    const isMemorial = Boolean(ornament.isMemorial || tpl.startsWith('memorial-'));
    const baseColor = ornament.colorHex || (isMemorial ? '#f5ecd9' : '#b91c2c');
    const accentColor = ornament.accentHex || '#e8bd5a';
    const pattern = ornament.pattern || (isMemorial ? 'soft-glow' : 'sparkle');
    const img = ornament.photoUrl ? await loadImage(ornament.photoUrl) : null;

    // Subtle soft remembrance aura behind memorial ornaments
    if (isMemorial) {
      const aura = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 1.32);
      aura.addColorStop(0, 'rgba(255,236,178,0.42)');
      aura.addColorStop(0.65, 'rgba(255,220,140,0.12)');
      aura.addColorStop(1, 'rgba(255,220,140,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.32, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brass cap & satin ribbon hanger seated cleanly for each silhouette
    const capOffsetByTpl = {
      'christmas-heart': 24,
      'memorial-porcelain-heart': 24,
      'christmas-bell': 8,
      'stocking': 10,
      'wrapped-present': 14,
      'irish-shamrock': 6,
    };
    const capY = cy - r - 6 * scale + (capOffsetByTpl[tpl] || 0) * scale;
    drawBrassCapAndRibbon(ctx, cx, capY, scale, isMemorial ? '#e6cc8a' : accentColor, isMemorial);

    // Drop shadow behind dimensional ornament body
    ctx.save();
    ctx.shadowColor = 'rgba(6, 12, 24, 0.52)';
    ctx.shadowBlur = 16 * scale;
    ctx.shadowOffsetY = 8 * scale;

    // Shape-specific handcrafted body!
    if (tpl === 'snow-globe') {
      // Brass pedestal base first
      const pedW = r * 1.24;
      const pedH = r * 0.42;
      const pedY = cy + r * 0.62;
      const pGrad = ctx.createLinearGradient(cx - pedW / 2, pedY, cx + pedW / 2, pedY);
      pGrad.addColorStop(0, '#7c5318');
      pGrad.addColorStop(0.32, '#f2d37c');
      pGrad.addColorStop(0.65, '#c48f31');
      pGrad.addColorStop(1, '#6f4814');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.roundRect(cx - pedW / 2, pedY, pedW, pedH, 8 * scale);
      ctx.fill();
      ctx.restore();

      // Snow globe glass sphere
      ctx.save();
      const gGrad = ctx.createRadialGradient(cx - r * 0.28, cy - r * 0.3, r * 0.1, cx, cy - r * 0.05, r * 1.05);
      gGrad.addColorStop(0, adjustColor(baseColor, 48));
      gGrad.addColorStop(0.6, baseColor);
      gGrad.addColorStop(1, adjustColor(baseColor, -42));
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.05, r * 0.94, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.05, r * 0.92, 0, Math.PI * 2);
      ctx.clip();
      // Snowy ground inside dome
      ctx.fillStyle = '#f4f8ff';
      ctx.beginPath();
      ctx.ellipse(cx, cy + r * 0.66, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      if (img) {
        drawFramedPortrait(ctx, img, cx, cy - r * 0.06, r * 0.62, r * 0.62, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy - r * 0.12, r * 0.72, scale);
      }
      // Floating snow specks inside dome
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      [
        [-0.52, -0.45, 3],
        [0.48, -0.35, 2.5],
        [-0.36, 0.18, 2.2],
        [0.42, 0.22, 2.8],
        [0.08, -0.62, 2.6],
        [-0.64, -0.04, 2.4],
        [0.62, -0.1, 2.1],
      ].forEach(([sx, sy, sr]) => {
        ctx.beginPath();
        ctx.arc(cx + sx * r, cy + sy * r, sr * scale, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      ctx.strokeStyle = 'rgba(232,246,255,0.72)';
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.05, r * 0.94, 0, Math.PI * 2);
      ctx.stroke();
      drawGlassSpecularArc(ctx, cx, cy - r * 0.05, r * 0.92, scale, 0.68);
      // Year engraved on brass pedestal
      ctx.fillStyle = '#3a2208';
      ctx.font = `bold ${Math.round(13 * scale)}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(String(ornament.year || 2026), cx, pedY + pedH * 0.66);
      ctx.restore();
    } else if (tpl === 'porcelain-star' || tpl === 'memorial-golden-star') {
      const grad = ctx.createRadialGradient(cx - r * 0.22, cy - r * 0.25, r * 0.08, cx, cy, r * 1.15);
      grad.addColorStop(0, adjustColor(baseColor, 36));
      grad.addColorStop(0.65, baseColor);
      grad.addColorStop(1, adjustColor(baseColor, -34));
      ctx.fillStyle = grad;
      drawStarPath(ctx, cx, cy, r * 1.12, r * 0.56, 5);
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawStarPath(ctx, cx, cy, r * 1.12, r * 0.56, 5);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3.6 * scale;
      ctx.stroke();
      ctx.clip();
      drawPatternOverlay(ctx, cx, cy, r, pattern, accentColor, scale);
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy + 2 * scale, r * 0.45, r * 0.45, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy + 2 * scale, r * 0.52, scale);
      }
    } else if (tpl === 'christmas-heart' || tpl === 'memorial-porcelain-heart') {
      const grad = ctx.createRadialGradient(cx - r * 0.26, cy - r * 0.3, r * 0.08, cx, cy, r * 1.15);
      grad.addColorStop(0, adjustColor(baseColor, 42));
      grad.addColorStop(0.62, baseColor);
      grad.addColorStop(1, adjustColor(baseColor, -38));
      ctx.fillStyle = grad;
      drawHeartPath(ctx, cx, cy, r * 1.06);
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawHeartPath(ctx, cx, cy, r * 1.06);
      ctx.clip();
      drawPatternOverlay(ctx, cx, cy, r, pattern, accentColor, scale);
      ctx.restore();

      ctx.save();
      drawHeartPath(ctx, cx, cy, r * 1.06);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 3.5 * scale;
      ctx.stroke();
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy - r * 0.04, r * 0.52, r * 0.5, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy - r * 0.04, r * 0.62, scale);
      }
      drawGlassSpecularArc(ctx, cx, cy - r * 0.14, r * 0.72, scale, isMemorial ? 0.36 : 0.52);
    } else if (tpl === 'paw-print' || tpl === 'memorial-paw-print') {
      const grad = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.2, r * 0.08, cx, cy, r * 1.05);
      grad.addColorStop(0, adjustColor(baseColor, 34));
      grad.addColorStop(1, adjustColor(baseColor, -30));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      // 4 sculpted toe pads around top arc
      ctx.fillStyle = isMemorial ? '#d8b668' : accentColor;
      [
        [-0.46, -0.34, 0.16, 0.21, -0.35],
        [-0.17, -0.54, 0.16, 0.22, -0.1],
        [0.17, -0.54, 0.16, 0.22, 0.1],
        [0.46, -0.34, 0.16, 0.21, 0.35],
      ].forEach(([tx, ty, trx, tryy, rot]) => {
        ctx.beginPath();
        ctx.ellipse(cx + tx * r, cy + ty * r, trx * r, tryy * r, rot, 0, Math.PI * 2);
        ctx.fill();
      });

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy + r * 0.18, r * 0.48, r * 0.44, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        // Large central paw pad
        ctx.fillStyle = isMemorial ? '#d8b668' : accentColor;
        ctx.beginPath();
        ctx.ellipse(cx, cy + r * 0.2, r * 0.44, r * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        drawMonogramOrMotif(ctx, ornament, cx, cy + r * 0.2, r * 0.44, scale);
      }
      ctx.restore();
    } else if (tpl === 'irish-shamrock') {
      // Gold rim drawn slightly larger underneath so the 3 emerald glass leaves merge cleanly with zero overlapping inner lines!
      ctx.fillStyle = accentColor;
      drawShamrockPath(ctx, cx, cy, r * 1.12);
      ctx.fill();
      ctx.restore();

      ctx.save();
      // Stem
      ctx.strokeStyle = adjustColor(baseColor, -14);
      ctx.lineWidth = 9 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy + r * 0.26);
      ctx.quadraticCurveTo(cx + r * 0.1, cy + r * 0.78, cx - r * 0.16, cy + r * 0.98);
      ctx.stroke();

      const grad = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.25, r * 0.1, cx, cy, r * 1.08);
      grad.addColorStop(0, adjustColor(baseColor, 46));
      grad.addColorStop(0.65, baseColor);
      grad.addColorStop(1, adjustColor(baseColor, -34));
      ctx.fillStyle = grad;
      drawShamrockPath(ctx, cx, cy, r * 1.04);
      ctx.fill();
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy - r * 0.02, r * 0.48, r * 0.48, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy - r * 0.02, r * 0.54, scale);
      }
      drawGlassSpecularArc(ctx, cx, cy - r * 0.38, r * 0.42, scale, 0.48);
    } else if (tpl === 'christmas-bell') {
      const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      grad.addColorStop(0, adjustColor(baseColor, 44));
      grad.addColorStop(0.42, baseColor);
      grad.addColorStop(0.76, adjustColor(baseColor, 26));
      grad.addColorStop(1, adjustColor(baseColor, -42));
      ctx.fillStyle = grad;
      drawBellPath(ctx, cx, cy, r * 1.05);
      ctx.fill();
      // Clapper
      ctx.fillStyle = '#8b5e18';
      ctx.beginPath();
      ctx.arc(cx, cy + r * 0.82, r * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawBellPath(ctx, cx, cy, r * 1.05);
      ctx.strokeStyle = '#fae19c';
      ctx.lineWidth = 2.6 * scale;
      ctx.stroke();
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy + r * 0.06, r * 0.44, r * 0.44, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy + r * 0.08, r * 0.54, scale);
      }
    } else if (tpl === 'stocking') {
      const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      grad.addColorStop(0, adjustColor(baseColor, 26));
      grad.addColorStop(1, adjustColor(baseColor, -34));
      ctx.fillStyle = grad;
      drawStockingPath(ctx, cx, cy + 4 * scale, r * 1.08);
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawStockingPath(ctx, cx, cy + 4 * scale, r * 1.08);
      ctx.clip();
      drawPatternOverlay(ctx, cx, cy, r, pattern, accentColor, scale);
      ctx.restore();

      // Plush stitched cream cuff
      ctx.save();
      ctx.fillStyle = '#fbf4e4';
      ctx.strokeStyle = '#d9c59d';
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.roundRect(cx - r * 0.46, cy - r * 0.82, r * 0.94, r * 0.34, 10 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx + r * 0.02, cy + r * 0.24, r * 0.36, r * 0.36, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx + r * 0.02, cy + r * 0.26, r * 0.44, scale);
      }
    } else if (tpl === 'wrapped-present') {
      const bw = r * 1.56;
      const bh = r * 1.48;
      const bx = cx - bw / 2;
      const by = cy - bh / 2 + 4 * scale;
      const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
      grad.addColorStop(0, adjustColor(baseColor, 28));
      grad.addColorStop(1, adjustColor(baseColor, -36));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 12 * scale);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 12 * scale);
      ctx.clip();
      drawPatternOverlay(ctx, cx, cy, r, pattern, accentColor, scale);
      // Cross satin ribbons
      ctx.fillStyle = accentColor;
      ctx.fillRect(cx - 10 * scale, by, 20 * scale, bh);
      ctx.fillRect(bx, cy - 8 * scale, bw, 20 * scale);
      ctx.restore();

      ctx.strokeStyle = '#fae19c';
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 12 * scale);
      ctx.stroke();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy + 4 * scale, r * 0.5, r * 0.5, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy + 4 * scale, r * 0.56, scale);
      }
    } else if (tpl === 'picture-frame' || tpl === 'memorial-photo-frame') {
      // Ornate heirloom oval Christmas picture frame
      const rx = r * 0.86;
      const ry = r * 1.04;
      const fGrad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
      fGrad.addColorStop(0, '#fae4a4');
      fGrad.addColorStop(0.35, baseColor);
      fGrad.addColorStop(0.7, '#d9a944');
      fGrad.addColorStop(1, adjustColor(baseColor, -30));
      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = '#f8df96';
      ctx.lineWidth = 4 * scale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy, rx * 0.78, ry * 0.78, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawFramedPortrait(ctx, null, cx, cy, rx * 0.78, ry * 0.78, { scale, isMemorial });
        drawMonogramOrMotif(ctx, ornament, cx, cy, r * 0.65, scale);
      }
      if (!isMemorial) {
        drawPatternOverlay(ctx, cx, cy + 10 * scale, r, 'holly', accentColor, scale);
      }
    } else if (tpl === 'wooden-carved' || tpl === 'gingerbread') {
      // Turned walnut wood OR spiced gingerbread medallion
      const isWood = tpl === 'wooden-carved';
      const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r * 1.04);
      grad.addColorStop(0, adjustColor(baseColor, 34));
      grad.addColorStop(0.7, baseColor);
      grad.addColorStop(1, adjustColor(baseColor, -38));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.clip();
      if (isWood) {
        // Subtle warm wood grain rings
        ctx.strokeStyle = 'rgba(54,28,10,0.22)';
        ctx.lineWidth = 2 * scale;
        for (let k = 1; k <= 5; k++) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, r * (0.2 + k * 0.16), r * (0.16 + k * 0.15), 0.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      drawPatternOverlay(ctx, cx, cy, r, isWood ? pattern : 'icing', accentColor, scale);
      ctx.restore();

      ctx.strokeStyle = isWood ? '#e6be62' : '#fff4e0';
      ctx.lineWidth = (isWood ? 4 : 4.5) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.95, 0, Math.PI * 2);
      ctx.stroke();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy, r * 0.62, r * 0.62, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy, r * 0.68, scale);
      }
    } else if (tpl === 'candy-cane') {
      // Peppermint wreath ring around center cameo
      ctx.fillStyle = '#fff9f0';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = baseColor;
      ctx.lineWidth = 14 * scale;
      for (let i = -4; i <= 4; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * 28 * scale - r, cy - r);
        ctx.lineTo(cx + i * 28 * scale + r, cy + r);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = '#e8bd5a';
      ctx.lineWidth = 3 * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy, r * 0.66, r * 0.66, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawFramedPortrait(ctx, null, cx, cy, r * 0.66, r * 0.66, { scale, isMemorial });
        drawMonogramOrMotif(ctx, ornament, cx, cy, r * 0.62, scale);
      }
      drawGlassSpecularArc(ctx, cx, cy, r * 0.94, scale, 0.45);
    } else {
      // Glass Ball, Snowflake, Memorial Candle, Memorial Angel, Memorial Feather — luminous dimensional glass/porcelain medallion
      const grad = ctx.createRadialGradient(cx - r * 0.32, cy - r * 0.34, r * 0.08, cx, cy, r * 1.05);
      grad.addColorStop(0, adjustColor(baseColor, isMemorial ? 18 : 54));
      grad.addColorStop(0.55, baseColor);
      grad.addColorStop(1, adjustColor(baseColor, isMemorial ? -24 : -48));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.clip();
      drawPatternOverlay(ctx, cx, cy, r, pattern, accentColor, scale);
      ctx.restore();

      ctx.strokeStyle = isMemorial ? '#d8b464' : hexToRgba(accentColor, 0.72);
      ctx.lineWidth = (isMemorial ? 3.5 : 2.6) * scale;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
      ctx.stroke();

      if (img) {
        drawFramedPortrait(ctx, img, cx, cy, r * 0.64, r * 0.64, { scale, isMemorial, photoSourceType: ornament.photoSourceType });
      } else {
        drawMonogramOrMotif(ctx, ornament, cx, cy, r * 0.78, scale);
      }
      drawGlassSpecularArc(ctx, cx, cy, r * 0.94, scale, isMemorial ? 0.34 : 0.62);
    }

    // Optional clean engraved nameplate ribbon underneath (when opts.showLabel is true)
    if (opts.showLabel && (ornament.title || ornament.creatorName)) {
      const label = String(ornament.title || ornament.creatorName || '').slice(0, 18);
      const pillY = height - 22 * scale;
      ctx.save();
      ctx.font = `bold ${Math.round(13.5 * scale)}px Georgia, serif`;
      const tw = Math.min(width - 18 * scale, ctx.measureText(label).width + 22 * scale);
      ctx.fillStyle = isMemorial ? 'rgba(248,242,226,0.94)' : 'rgba(18,30,48,0.9)';
      ctx.strokeStyle = isMemorial ? '#cfa954' : '#e8bd5a';
      ctx.lineWidth = 1.6 * scale;
      ctx.beginPath();
      ctx.roundRect(cx - tw / 2, pillY - 12 * scale, tw, 24 * scale, 12 * scale);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isMemorial ? '#4c3512' : '#fff7e5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, pillY + 0.5 * scale);
      ctx.restore();
    }
  }

  /**
   * Generate a downloadable 900x1120 Printable Ornament Keepsake Card locally ($0.00!)
   */
  async function renderOrnamentKeepsakeCard(canvas, ornament = {}, familyTitle = 'Holiday World') {
    const W = 900;
    const H = 1120;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const isMem = Boolean(ornament.isMemorial);
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    if (isMem) {
      bg.addColorStop(0, '#202634');
      bg.addColorStop(1, '#121822');
    } else {
      bg.addColorStop(0, '#142a44');
      bg.addColorStop(1, '#0b1829');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Ornate heirloom border
    ctx.strokeStyle = '#e4bc62';
    ctx.lineWidth = 8;
    ctx.strokeRect(26, 26, W - 52, H - 52);
    ctx.strokeStyle = 'rgba(244,218,150,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, W - 84, H - 84);

    // Header
    ctx.fillStyle = '#f5d98e';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      isMem ? 'IN LOVING MEMORY • OUR FAMILY CHRISTMAS TREE' : `${familyTitle.toUpperCase()} CHRISTMAS TREE • ${ornament.year || 2026}`,
      W / 2,
      96
    );

    // Render large dimensional ornament onto offscreen canvas and center it
    const off = document.createElement('canvas');
    await renderOrnamentToCanvas(off, ornament, { width: 420, height: 490, dpr: 1, showLabel: false });
    ctx.drawImage(off, (W - 420) / 2, 118, 420, 490);

    // Title & dedication
    ctx.fillStyle = '#fff7e6';
    ctx.font = 'bold 52px Georgia, serif';
    ctx.fillText(String(ornament.title || ornament.creatorName || 'Family Ornament').slice(0, 32), W / 2, 668);

    const metaBits = [];
    if (ornament.dedication) metaBits.push(ornament.dedication);
    if (ornament.yearsLabel) metaBits.push(ornament.yearsLabel);
    if (ornament.household) metaBits.push(ornament.household);
    metaBits.push(`Christmas ${ornament.year || 2026}`);
    ctx.fillStyle = '#e8c97e';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(metaBits.join('  •  ').slice(0, 64), W / 2, 718);

    // Wrapped personal message
    if (ornament.message) {
      ctx.fillStyle = '#f5ebd5';
      ctx.font = 'italic 30px Georgia, serif';
      const words = `“${ornament.message}”`.split(/\s+/);
      const lines = [];
      let line = '';
      for (const w of words) {
        const test = line ? `${line} ${w}` : w;
        if (ctx.measureText(test).width > W - 160 && line) {
          lines.push(line);
          line = w;
        } else {
          line = test;
        }
      }
      if (line) lines.push(line);
      lines.slice(0, 6).forEach((ln, idx) => {
        ctx.fillText(ln, W / 2, 792 + idx * 42);
      });
    }

    ctx.fillStyle = 'rgba(242,216,154,0.75)';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(
      ornament.hasAudio
        ? `🎙️ Includes a preserved ${Math.max(1, Math.round(ornament.audioDurationSec || 15))}s recorded Christmas voice message`
        : `${familyTitle} Christmas World • Keepsake Ornament`,
      W / 2,
      H - 72
    );
  }

  /**
   * Generate a downloadable 1800x1200 Decorated Family Christmas Tree Keepsake Photo ($0.00!)
   */
  async function renderTreeKeepsakePhoto(canvas, { ornaments = [], year = 2026, sideLabel = 'Village Front', familyTitle = 'Holiday World' } = {}) {
    const W = 1800;
    const H = 1200;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Twilight Gingerbread Lane backdrop
    const bgImg = await loadImage('/assets/scenes/village.jpg');
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, W, H);
      ctx.fillStyle = 'rgba(10, 18, 34, 0.56)';
      ctx.fillRect(0, 0, W, H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#0d1b30');
      grad.addColorStop(1, '#1a2f4a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    // Painted lush evergreen tree silhouette in center
    const cx = W / 2;
    const tiers = [
      { topY: 165, botY: 380, halfW: 155 },
      { topY: 280, botY: 530, halfW: 240 },
      { topY: 420, botY: 700, halfW: 325 },
      { topY: 580, botY: 880, halfW: 410 },
      { topY: 740, botY: 1030, halfW: 495 },
    ];
    // Warm wooden trunk
    ctx.fillStyle = '#5a361a';
    ctx.fillRect(cx - 56, 980, 112, 130);

    tiers.forEach((t, idx) => {
      const g = ctx.createLinearGradient(cx, t.topY, cx, t.botY);
      g.addColorStop(0, idx % 2 === 0 ? '#1b5e38' : '#165230');
      g.addColorStop(1, '#0b311c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, t.topY);
      ctx.quadraticCurveTo(cx + t.halfW * 0.62, (t.topY + t.botY) / 2, cx + t.halfW, t.botY);
      ctx.quadraticCurveTo(cx, t.botY + 46, cx - t.halfW, t.botY);
      ctx.quadraticCurveTo(cx - t.halfW * 0.62, (t.topY + t.botY) / 2, cx, t.topY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(235,245,255,0.22)';
      ctx.lineWidth = 3;
      ctx.stroke();
    });

    // Illuminated Golden Star topper
    const starGlow = ctx.createRadialGradient(cx, 138, 12, cx, 138, 120);
    starGlow.addColorStop(0, 'rgba(255,240,175,0.92)');
    starGlow.addColorStop(0.5, 'rgba(244,198,86,0.34)');
    starGlow.addColorStop(1, 'rgba(244,198,86,0)');
    ctx.fillStyle = starGlow;
    ctx.beginPath();
    ctx.arc(cx, 138, 120, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe594';
    drawStarPath(ctx, cx, 138, 54, 22, 5);
    ctx.fill();

    // Twinkling fairy lights across boughs
    const lightCols = ['#fff0b8', '#ff7b6b', '#6be0ff', '#ffe27a', '#7ef2a6'];
    for (let i = 0; i < 65; i++) {
      const t = i / 65;
      const ly = 220 + t * 770;
      const spread = 85 + t * 380;
      const lx = cx + Math.sin(i * 2.3) * spread;
      const col = lightCols[i % lightCols.length];
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(lx, ly, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Paint each ornament on its branch
    const off = document.createElement('canvas');
    for (const orn of ornaments) {
      await renderOrnamentToCanvas(off, orn, { width: 112, height: 132, dpr: 1, showLabel: true });
      const ox = (Number(orn.x) / 100) * W;
      const oy = (Number(orn.y) / 100) * H;
      ctx.drawImage(off, ox - 56, oy - 66, 112, 132);
    }

    // Heirloom frame & title banner
    ctx.strokeStyle = '#e5bc60';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    ctx.fillStyle = 'rgba(12, 22, 38, 0.9)';
    ctx.beginPath();
    ctx.roundRect(W / 2 - 470, H - 144, 940, 108, 22);
    ctx.fill();
    ctx.strokeStyle = '#e8bd5a';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#fae4a8';
    ctx.font = 'bold 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${familyTitle} Christmas Tree`, W / 2, H - 114);

    ctx.fillStyle = '#fff6e0';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`Christmas ${year}  •  ${sideLabel} (${ornaments.length} ${ornaments.length === 1 ? 'Ornament' : 'Ornaments'})`, W / 2, H - 84);

    ctx.fillStyle = '#e7d7b4';
    ctx.font = 'italic 22px Georgia, serif';
    ctx.fillText('Decorated together, near and far.', W / 2, H - 56);
  }

  window.OrnamentRenderer = {
    renderOrnamentToCanvas,
    renderOrnamentKeepsakeCard,
    renderTreeKeepsakePhoto,
  };
})();
