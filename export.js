/*!
 * Scanner Drift: export
 * Saves what's on screen as SVG, PNG, JPG, PDF or an animated GIF.
 *
 * How it works: the visible [data-scan] elements are measured (glyph by glyph
 * for text) and rebuilt as a standalone SVG that carries a copy of the scanner
 * filter at the current settings. That SVG is the SVG export; the other
 * formats rasterize it. GIF frames re-render the same SVG at different
 * distortion levels so the drift loops.
 *
 * Needs scanner-drift.js. PDF uses vendor/jspdf.umd.min.js and GIF uses
 * vendor/gifenc.js; both load only when first needed.
 */
(function (global) {
  'use strict';

  const BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');
  const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400;500;900&display=swap';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Math.round(n * 100) / 100;

  /* ---------- helpers ---------- */
  const scripts = {};
  function loadScript(src) {
    if (!scripts[src]) scripts[src] = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = BASE + src; s.onload = ok; s.onerror = () => fail(new Error('Could not load ' + src));
      document.head.appendChild(s);
    });
    return scripts[src];
  }

  const toDataURL = blob => new Promise((ok, fail) => {
    const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob);
  });

  const dataCache = new Map();
  async function imageData(src) {
    if (src.startsWith('data:')) return src;
    if (!dataCache.has(src)) dataCache.set(src, fetch(src).then(r => r.blob()).then(toDataURL));
    return dataCache.get(src);
  }

  // Embed the web font so text keeps its typeface inside the exported SVG.
  // If the font can't be fetched, the SVG falls back to the next font in the stack.
  let fontCSS = null;
  async function fonts(needed) {
    if (!needed) return '';
    if (fontCSS !== null) return fontCSS;
    try {
      let css = await (await fetch(FONT_CSS)).text();
      const urls = [...new Set(css.match(/https:[^)'"]+\.woff2/g) || [])];
      for (const u of urls) css = css.split(u).join(await toDataURL(await (await fetch(u)).blob()));
      fontCSS = css;
    } catch (_) { fontCSS = ''; }
    return fontCSS;
  }

  function stamp() {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------- 1. measure the screen ---------- */
  const measureCtx = document.createElement('canvas').getContext('2d');
  function ascentOf(cs) {
    measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = measureCtx.measureText('Hgjy');
    return m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8;
  }
  const transparent = c => !c || c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);

  function measure(selector) {
    const W = innerWidth, H = innerHeight;
    const rs = document.documentElement.style;
    // measure without the stretch; it's re-applied in the SVG as a transform
    const keep = {};
    ['--scan-stretch', '--scan-stretch-x'].forEach(p => { keep[p] = rs.getPropertyValue(p); rs.setProperty(p, '1'); });
    const items = [];
    let usesWebFont = false;

    document.querySelectorAll(selector).forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -300 || r.top > H + 300 || r.width === 0) return;
      const it = { x: r.left, y: r.top, w: r.width, h: r.height, parts: [] };
      const rel = b => ({ x: b.left - r.left, y: b.top - r.top, w: b.width, h: b.height });

      // halftone placeholder plates
      el.querySelectorAll('.ph').forEach(ph => {
        const cs = getComputedStyle(ph);
        it.parts.push(Object.assign({ type: 'ph', bg: cs.backgroundColor, ink: cs.color, dark: document.body.classList.contains('black') }, rel(ph.getBoundingClientRect())));
      });
      // images
      (el.tagName === 'IMG' ? [el] : el.querySelectorAll('img')).forEach(img => {
        it.parts.push(Object.assign({ type: 'img', src: img.currentSrc || img.src }, rel(img.getBoundingClientRect())));
      });
      // text, glyph by glyph, so wrapping, alignment and spacing match exactly
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node; (node = walker.nextNode());) {
        if (!node.data.trim()) continue;
        const parent = node.parentElement, cs = getComputedStyle(parent);
        if (parent !== el && !transparent(cs.backgroundColor)) {
          it.parts.push(Object.assign({ type: 'box', fill: cs.backgroundColor }, rel(parent.getBoundingClientRect())));
        }
        const asc = ascentOf(cs), xs = [], ys = [], chars = [];
        for (let i = 0; i < node.data.length; i++) {
          const ch = node.data[i];
          if (/\s/.test(ch)) continue;
          range.setStart(node, i); range.setEnd(node, i + 1);
          const b = range.getClientRects()[0];
          if (!b) continue;
          chars.push(ch); xs.push(num(b.left - r.left)); ys.push(num(b.top - r.top + asc));
        }
        if (/Albert Sans/i.test(cs.fontFamily)) usesWebFont = true;
        it.parts.push({ type: 'text', chars, xs, ys, family: cs.fontFamily, weight: cs.fontWeight,
          style: cs.fontStyle, size: parseFloat(cs.fontSize), fill: cs.color });
      }
      items.push(it);
    });

    Object.entries(keep).forEach(([p, v]) => v ? rs.setProperty(p, v) : rs.removeProperty(p));
    return { W, H, items, usesWebFont, bg: getComputedStyle(document.body).backgroundColor };
  }

  /* ---------- 2. build the SVG ---------- */
  async function buildSVG(model, drift, st, cache) {
    const { W, H } = model;
    const fid = 'scanner-drift-export';
    const filter = new XMLSerializer().serializeToString(drift.filterFor(fid, st));
    const t = drift.stretchFor(st);
    const defs = [], body = [];
    let pid = 0;

    for (const it of model.items) {
      const ox = num(it.w * t.ox), oy = num(it.h * t.oy);
      const parts = [`<rect width="${num(it.w)}" height="${num(it.h)}" fill="none"/>`];
      for (const p of it.parts) {
        if (p.type === 'ph') {
          const tile = p.dark ? 16 : 14, rad = p.dark ? 3.4 : 3.4, id = 'dots' + (pid++);
          defs.push(`<pattern id="${id}" x="${num(p.x)}" y="${num(p.y)}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse"><circle cx="${tile / 2}" cy="${tile / 2}" r="${rad}" fill="${p.ink}"/></pattern>`);
          parts.push(`<rect x="${num(p.x)}" y="${num(p.y)}" width="${num(p.w)}" height="${num(p.h)}" fill="${p.bg}"/>`,
            `<rect x="${num(p.x)}" y="${num(p.y)}" width="${num(p.w)}" height="${num(p.h)}" fill="url(#${id})"/>`,
            `<rect x="${num(p.x + .5)}" y="${num(p.y + .5)}" width="${num(p.w - 1)}" height="${num(p.h - 1)}" fill="none" stroke="${p.ink}"/>`);
        } else if (p.type === 'img') {
          const href = await (cache ? cache(p.src) : imageData(p.src));
          parts.push(`<image href="${href}" x="${num(p.x)}" y="${num(p.y)}" width="${num(p.w)}" height="${num(p.h)}" preserveAspectRatio="xMidYMid meet"/>`);
        } else if (p.type === 'box') {
          parts.push(`<rect x="${num(p.x)}" y="${num(p.y)}" width="${num(p.w)}" height="${num(p.h)}" fill="${p.fill}"/>`);
        } else if (p.type === 'text' && p.chars.length) {
          parts.push(`<text x="${p.xs.join(' ')}" y="${p.ys.join(' ')}" font-family="${esc(p.family)}" font-weight="${p.weight}" font-style="${p.style}" font-size="${p.size}" fill="${p.fill}" xml:space="preserve">${esc(p.chars.join(''))}</text>`);
        }
      }
      // outer group: position + stretch (CSS transform); inner group: the filter, in the element's own space
      body.push(`<g transform="translate(${num(it.x)} ${num(it.y)}) translate(${ox} ${oy}) scale(${num(t.sx)} ${num(t.sy)}) translate(${-ox} ${-oy})"><g filter="url(#${fid})">${parts.join('')}</g></g>`);
    }

    const css = await fonts(model.usesWebFont);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<defs>${css ? `<style>${css}</style>` : ''}${filter}${defs.join('')}</defs>` +
      `<rect width="${W}" height="${H}" fill="${model.bg}"/>${body.join('')}</svg>`;
  }

  /* ---------- 3. rasterize ---------- */
  async function rasterize(svg, w, h, scale) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.width = w; img.height = h;
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(w * scale); c.height = Math.round(h * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }
  const canvasBlob = (c, type, q) => new Promise(ok => c.toBlob(ok, type, q));

  /* ---------- 4. formats ---------- */
  async function exportAs(format, drift, opts) {
    opts = Object.assign({ selector: '[data-scan]', name: 'scanner-drift', scale: Math.min(2, Math.max(1, devicePixelRatio || 1)) * 1, onProgress() {} }, opts);
    const model = measure(opts.selector);
    const st = drift.state();
    const name = `${opts.name}-${stamp()}`;
    const say = opts.onProgress;

    if (format === 'svg') {
      say('Building SVG…');
      const svg = await buildSVG(model, drift, st);
      return download(new Blob([svg], { type: 'image/svg+xml' }), name + '.svg');
    }

    if (format === 'png' || format === 'jpg' || format === 'pdf') {
      say('Rendering…');
      const c = await rasterize(await buildSVG(model, drift, st), model.W, model.H, 2);
      if (format === 'png') return download(await canvasBlob(c, 'image/png'), name + '.png');
      if (format === 'jpg') return download(await canvasBlob(c, 'image/jpeg', 0.92), name + '.jpg');
      say('Building PDF…');
      await loadScript('vendor/jspdf.umd.min.js');
      const { jsPDF } = global.jspdf;
      const pdf = new jsPDF({ orientation: model.W > model.H ? 'landscape' : 'portrait', unit: 'pt', format: [model.W, model.H] });
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, model.W, model.H);
      return download(pdf.output('blob'), name + '.pdf');
    }

    if (format === 'gif') {
      await loadScript('vendor/gifenc.js');
      const { GIFEncoder, quantize, applyPalette } = global.gifenc;
      const frames = opts.frames || 24, delay = opts.delay || 60;
      const scale = Math.min(1, (opts.gifWidth || 720) / model.W);
      // The loop eases from clean to your current distortion and back.
      // If the glass is nearly clean, it uses a strong default so there's something to see.
      const A = Math.max(st.a, 0.7), M = st.m;
      const imgs = new Map();
      const cache = src => { if (!imgs.has(src)) imgs.set(src, imageData(src)); return imgs.get(src); };
      const gif = GIFEncoder();
      for (let i = 0; i < frames; i++) {
        say(`Rendering GIF frame ${i + 1} of ${frames}…`);
        const k = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / frames);
        const fst = Object.assign({}, st, { a: A * k, m: M * k, y: st.y + Math.sin(2 * Math.PI * i / frames) * 420 });
        const c = await rasterize(await buildSVG(model, drift, fst, cache), model.W, model.H, scale);
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        const palette = quantize(data, 256);
        gif.writeFrame(applyPalette(data, palette), c.width, c.height, { palette, delay });
      }
      gif.finish();
      return download(new Blob([gif.bytes()], { type: 'image/gif' }), name + '.gif');
    }

    throw new Error('Unknown format: ' + format);
  }

  /* ---------- slit-scan mode: export straight from the recorded scan ---------- */
  async function exportScan(format, slit, opts) {
    opts = Object.assign({ name: 'scanner-scan', onProgress() {}, gifWidth: 720, frames: 36, delay: 50, lineColor: '#7df9ff' }, opts);
    const say = opts.onProgress, W = slit.width, H = slit.height;
    const name = `${opts.name}-${stamp()}`;
    if (!slit.scanned()) throw new Error('Scroll down to scan something first.');

    if (format === 'gif') {
      await loadScript('vendor/gifenc.js');
      const { GIFEncoder, quantize, applyPalette } = global.gifenc;
      const scale = Math.min(1, opts.gifWidth / W);
      const c = document.createElement('canvas');
      c.width = Math.round(W * scale); c.height = Math.round(H * scale);
      const x = c.getContext('2d');
      x.fillStyle = slit.cfg.background; x.fillRect(0, 0, c.width, c.height);
      const source = slit.cfg.source(scale, W, H);
      const gif = GIFEncoder();
      const F = opts.frames, hold = 8;
      let done = 0;
      for (let i = 0; i < F + hold; i++) {
        say(`Rendering GIF frame ${Math.min(i + 1, F)} of ${F}…`);
        const to = Math.round(Math.min(1, (i + 1) / F) * H);
        slit.renderRows(c, scale, done, to, source); done = to;
        // draw the scan head on a copy so it doesn't get baked into the scan
        const frame = document.createElement('canvas'); frame.width = c.width; frame.height = c.height;
        const f = frame.getContext('2d'); f.drawImage(c, 0, 0);
        if (i < F) { f.fillStyle = opts.lineColor; f.fillRect(0, Math.max(0, to * scale - 2), frame.width, 2); }
        const data = f.getImageData(0, 0, frame.width, frame.height).data;
        const palette = quantize(data, 256);
        gif.writeFrame(applyPalette(data, palette), frame.width, frame.height, { palette, delay: i === F + hold - 1 ? 1200 : opts.delay });
        await new Promise(r => setTimeout(r)); // keep the page responsive
      }
      gif.finish();
      return download(new Blob([gif.bytes()], { type: 'image/gif' }), name + '.gif');
    }

    say('Rendering…');
    const c = slit.render(2);
    if (format === 'png') return download(await canvasBlob(c, 'image/png'), name + '.png');
    if (format === 'jpg') return download(await canvasBlob(c, 'image/jpeg', 0.92), name + '.jpg');
    if (format === 'svg') {
      // a scan is pixels by nature, so the SVG wraps the full-resolution image
      const href = c.toDataURL('image/png');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><image href="${href}" width="${W}" height="${H}"/></svg>`;
      return download(new Blob([svg], { type: 'image/svg+xml' }), name + '.svg');
    }
    if (format === 'pdf') {
      say('Building PDF…');
      await loadScript('vendor/jspdf.umd.min.js');
      const { jsPDF } = global.jspdf;
      const pdf = new jsPDF({ orientation: W > H ? 'landscape' : 'portrait', unit: 'pt', format: [W, H] });
      pdf.addImage(c.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, W, H);
      return download(pdf.output('blob'), name + '.pdf');
    }
    throw new Error('Unknown format: ' + format);
  }

  global.ScannerExport = { exportAs, exportScan, measure, buildSVG };
})(window);
