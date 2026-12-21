/*!
 * Scanner Drift: slit-scan
 * A real scanner effect: a scan head moves down a canvas copying one row at a
 * time from a source image, while the source follows the mouse with a lag and
 * a slow wobble. Moving while it scans bends what gets captured.
 * Inspired by "Warp Text Scan" by Juan Fuentes (codepen.io/JuanFuentes/pen/xNwbbW).
 *
 * The host page decides where the head is (scroll position, a timer, anything)
 * by calling setHead(y) each frame, and supplies the source via source(scale).
 * Every captured row's offset is recorded, so the scan can be re-rendered at
 * any resolution for export.
 *
 *   const slit = ScannerSlit.init({ canvas, source: scale => myCanvas, background: '#000' });
 *   slit.setHead(y);   // usually from scroll
 *   slit.clear();      // wipe and start over
 *   slit.render(2);    // a 2x canvas of the scan so far, for export
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    lag: 0.05,        // how quickly the source catches up with the mouse (lower = more warp)
    followX: 1,       // how far the source follows the mouse sideways (1 = full)
    followY: 0.35,    // how far it follows up and down (vertical moves stretch and squash)
    wobble: 0.15,     // rotation wobble, radians
    wobbleSpeed: 0.8, // wobble cycles per second (roughly)
    background: '#000'
  };

  function init(options) {
    const cfg = Object.assign({}, DEFAULTS, options || {});
    const canvas = cfg.canvas;
    const ctx = canvas.getContext('2d');
    let W = 0, H = 0, dpr = 1, rows = [], src = null, head = null;
    let target = { x: 0, y: 0 }, pos = { x: 0, y: 0 }, last = null;
    let raf = 0, alive = true, t0 = performance.now();

    function size() {
      dpr = Math.min(2, global.devicePixelRatio || 1);
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      rows = new Array(H).fill(null);
      src = null; last = null;
      ctx.fillStyle = cfg.background; ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    function onPointer(e) {
      const r = canvas.getBoundingClientRect();
      target.x = (e.clientX - r.left - r.width / 2) * cfg.followX;
      target.y = (e.clientY - r.top - r.height / 2) * cfg.followY;
    }
    global.addEventListener('pointermove', onPointer, { passive: true });

    // Draw one row of the source, shifted and rotated, into ctx at the given scale
    function drawRow(c, source, y, st, scale, rowH) {
      c.save();
      c.beginPath(); c.rect(0, y * scale, W * scale, rowH * scale); c.clip();
      c.fillStyle = cfg.background; c.fillRect(0, y * scale, W * scale, rowH * scale);
      c.translate((W / 2 + st.dx) * scale, (H / 2 + st.dy) * scale);
      c.rotate(st.ang);
      c.translate(-W / 2 * scale, -H / 2 * scale);
      c.drawImage(source, 0, 0);
      c.restore();
    }

    function getSource() {
      if (!src) src = cfg.source(dpr, W, H);
      return src;
    }

    function tick(now) {
      if (!alive) return;
      pos.x += (target.x - pos.x) * cfg.lag;
      pos.y += (target.y - pos.y) * cfg.lag;
      const st = { dx: pos.x, dy: pos.y, ang: Math.sin((now - t0) / 1000 * cfg.wobbleSpeed * 2) * cfg.wobble };

      if (head !== null && W) {
        const h = Math.max(0, Math.min(H - 1, Math.round(head)));
        if (last === null) last = { y: h, st };
        const from = last.y, steps = Math.abs(h - from);
        const s = getSource();
        // write every row the head passed this frame, easing between the last state and this one
        for (let i = steps ? 1 : 0; i <= steps; i++) {
          const y = from + Math.sign(h - from) * i, k = steps ? i / steps : 1;
          const rs = { dx: last.st.dx + (st.dx - last.st.dx) * k, dy: last.st.dy + (st.dy - last.st.dy) * k, ang: last.st.ang + (st.ang - last.st.ang) * k };
          rows[y] = rs;
          drawRow(ctx, s, y, rs, dpr, 1);
        }
        last = { y: h, st };
      }
      raf = requestAnimationFrame(tick);
    }

    size();
    const ro = new ResizeObserver(() => { if (canvas.clientWidth !== W || canvas.clientHeight !== H) size(); });
    ro.observe(canvas);
    raf = requestAnimationFrame(tick);

    return {
      cfg,
      get width() { return W; }, get height() { return H; },
      /** Move the scan head to row y (CSS px). Pass null to pause scanning. */
      setHead(y) { head = y; if (y === null) last = null; },
      /** Call when the source content changes (text, images, colours) */
      invalidate() { src = null; },
      /** Wipe the scan */
      clear() { rows.fill(null); last = null; ctx.fillStyle = cfg.background; ctx.fillRect(0, 0, canvas.width, canvas.height); },
      /** How many rows have been captured */
      scanned() { return rows.reduce((n, r) => n + (r ? 1 : 0), 0); },
      /** Re-render the scan at any scale. upTo limits it to rows above that line (for animating). */
      render(scale, upTo, into) {
        const c = into || document.createElement('canvas');
        if (!into) { c.width = Math.round(W * scale); c.height = Math.round(H * scale); }
        const x = c.getContext('2d');
        if (!into) { x.fillStyle = cfg.background; x.fillRect(0, 0, c.width, c.height); }
        const s = cfg.source(scale, W, H);
        const end = upTo == null ? H : Math.min(H, upTo);
        for (let y = 0; y < end; y++) if (rows[y]) drawRow(x, s, y, rows[y], scale, 1);
        return c;
      },
      /** Render rows [from, to) onto an existing canvas: used to build GIF frames progressively */
      renderRows(c, scale, from, to, source) {
        const x = c.getContext('2d');
        for (let y = from; y < Math.min(H, to); y++) if (rows[y]) drawRow(x, source, y, rows[y], scale, 1);
      },
      set(opts) { Object.assign(cfg, opts); },
      destroy() { alive = false; cancelAnimationFrame(raf); ro.disconnect(); global.removeEventListener('pointermove', onPointer); }
    };
  }

  global.ScannerSlit = { init, defaults: DEFAULTS };
})(window);
