/*!
 * Scanner Drift
 * Scroll- and mouse-driven scanner distortion for any HTML element.
 * Scrolling warps, slices, stretches and echoes elements vertically;
 * moving the mouse left or right stretches and echoes them sideways.
 * The distortion holds where you leave it (unless `release` > 0).
 *
 * Usage:
 *   <div data-scan>Anything</div>
 *   <script src="scanner-drift.js"></script>
 *   <script>const drift = ScannerDrift.init();</script>
 *
 * Vanilla JS, no dependencies. Respects prefers-reduced-motion.
 */
(function (global) {
  'use strict';

  const DEFAULTS = {
    selector: '[data-scan]', // elements to distort
    warp: 140,          // smooth S-curve warp, px
    slice: 70,          // stepped row shifts, px
    streak: 14,         // sideways smear inside streak bands, px
    echo: 18,           // gap between vertical echo repeats at full scroll speed, px
    blur: 0,            // soft vertical blur, px (the look is crisp; keep low)
    stretch: 0.25,      // extra height at full scroll speed (0.25 = 125%)
    mouseStretch: 0.2,  // extra width at full mouse speed (0.2 = 120%)
    mouseEcho: 26,      // gap between sideways echo repeats at full mouse speed, px
    split: 6,           // RGB fringe, px
    sliceEvery: 280,    // re-cut the slices every N px of scroll
    sensitivity: 1,     // scroll speed -> distortion
    mouseSensitivity: 1,// mouse speed -> distortion
    ease: 0.12,         // how fast the distortion responds
    release: 0,         // 0 = hold forever when motion stops; 0.01-0.1 = fade
    scroller: null      // element that scrolls, if not the window
  };

  const FILTER_ID = 'scanner-drift-filter';

  const SVG = `
<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false" data-scanner-drift>
  <filter id="${FILTER_ID}" x="-20%" y="-30%" width="140%" height="160%" color-interpolation-filters="sRGB">
    <feGaussianBlur data-k="blur" in="SourceGraphic" stdDeviation="0 0" result="src"/>
    <feTurbulence data-k="warpNoise" type="fractalNoise" baseFrequency="0.0025 0.007" numOctaves="2" seed="7" result="warpNoise"/>
    <feDisplacementMap data-k="warp" in="src" in2="warpNoise" scale="0" xChannelSelector="R" yChannelSelector="G" result="warped"/>
    <feTurbulence data-k="sliceNoise" type="fractalNoise" baseFrequency="0.00001 0.018" numOctaves="1" seed="2" result="sliceRaw"/>
    <feComponentTransfer in="sliceRaw" result="sliceMap">
      <feFuncR type="discrete" tableValues="0.15 0.85 0.3 0.5 0.5 0.62 0.5 0.38 0.75 0.05"/>
      <feFuncG type="linear" slope="0" intercept="0.5"/>
      <feFuncA type="linear" slope="0" intercept="1"/>
    </feComponentTransfer>
    <feDisplacementMap data-k="slice" in="warped" in2="sliceMap" scale="0" xChannelSelector="R" yChannelSelector="G" result="sliced"/>
    <feGaussianBlur data-k="streak" in="sliced" stdDeviation="0 0" result="streaked"/>
    <feColorMatrix in="sliceRaw" type="matrix" result="gA" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 1 0 0 0"/>
    <feComponentTransfer in="gA" result="streakMask"><feFuncA type="discrete" tableValues="0 0 1 0 0 0 1 0 1 0"/></feComponentTransfer>
    <feComposite in="streaked" in2="streakMask" operator="in" result="streakBands"/>
    <feMerge result="comp"><feMergeNode in="sliced"/><feMergeNode in="streakBands"/></feMerge>
    <feOffset data-k="e1" in="comp" dx="0" dy="0" result="e1o"/>
    <feComponentTransfer in="e1o" result="e1"><feFuncA type="linear" slope="0.55"/></feComponentTransfer>
    <feOffset data-k="e2" in="comp" dx="0" dy="0" result="e2o"/>
    <feComponentTransfer in="e2o" result="e2"><feFuncA type="linear" slope="0.3"/></feComponentTransfer>
    <feOffset data-k="e3" in="comp" dx="0" dy="0" result="e3o"/>
    <feComponentTransfer in="e3o" result="e3"><feFuncA type="linear" slope="0.14"/></feComponentTransfer>
    <feMerge result="echoed"><feMergeNode in="e3"/><feMergeNode in="e2"/><feMergeNode in="e1"/><feMergeNode in="comp"/></feMerge>
    <feColorMatrix in="echoed" type="matrix" result="r" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/>
    <feOffset data-k="r" in="r" dx="0" dy="0" result="rS"/>
    <feColorMatrix in="echoed" type="matrix" result="g" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"/>
    <feColorMatrix in="echoed" type="matrix" result="b" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"/>
    <feOffset data-k="b" in="b" dx="0" dy="0" result="bS"/>
    <feBlend in="rS" in2="g" mode="screen" result="rg"/>
    <feBlend in="rg" in2="bS" mode="screen"/>
  </filter>
</svg>`;

  function css(selector) {
    return `${selector}{filter:url(#${FILTER_ID});transform:scale(var(--scan-stretch-x,1),var(--scan-stretch,1));transform-origin:var(--scan-origin-x,50%) var(--scan-origin,0%);will-change:filter,transform}
@media (prefers-reduced-motion:reduce){${selector}{filter:none;transform:none}}`;
  }

  function init(options) {
    const cfg = Object.assign({}, DEFAULTS, options || {});
    if (global.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return { cfg, set() {}, clean() {}, destroy() {}, state() { return null; } };
    }

    // Inject filter + styles once
    const holder = document.createElement('div');
    holder.innerHTML = SVG;
    const svg = holder.firstElementChild;
    document.body.appendChild(svg);
    const style = document.createElement('style');
    style.setAttribute('data-scanner-drift', '');
    style.textContent = css(cfg.selector);
    document.head.appendChild(style);

    const k = {};
    svg.querySelectorAll('[data-k]').forEach(n => { k[n.dataset.k] = n; });
    const echoes = [k.e1, k.e2, k.e3];
    const root = document.documentElement;
    const scroller = cfg.scroller;
    const getY = () => scroller ? scroller.scrollTop : global.scrollY;

    let lastY = getY(), vel = 0, amt = 0, dir = 1;
    let mDX = 0, mVel = 0, mAmt = 0, mDir = 1, lastMX = null;
    let dirty = true, raf = 0, alive = true;

    function onPointer(e) {
      if (e.pointerType && e.pointerType !== 'mouse') return; // touch scrolling shouldn't trigger it
      if (lastMX !== null) mDX += e.clientX - lastMX;
      lastMX = e.clientX;
    }
    global.addEventListener('pointermove', onPointer, { passive: true });

    /* Every filter attribute for a given state. Shared by the live view and exports,
       so an exported frame matches the screen exactly. s = {a, m, dir, mDir, y} */
    function attrsFor(st) {
      const a = st.a, m = st.m, out = [];
      out.push(['blur', 'stdDeviation', `0 ${(a * cfg.blur).toFixed(2)}`]);
      out.push(['warp', 'scale', (a * cfg.warp).toFixed(1)]);
      out.push(['slice', 'scale', (a * cfg.slice * st.dir).toFixed(1)]);
      out.push(['streak', 'stdDeviation', `${(a * cfg.streak).toFixed(2)} 0`]);
      // Echoes trail behind the motion: scroll down -> repeats below; mouse right -> repeats left
      const ex = -m * cfg.mouseEcho * st.mDir, ey = a * cfg.echo * st.dir;
      ['e1', 'e2', 'e3'].forEach((key, i) => {
        out.push([key, 'dx', (ex * (i + 1)).toFixed(1)]);
        out.push([key, 'dy', (ey * (i + 1)).toFixed(1)]);
      });
      const split = Math.max(a, m) * cfg.split * (m > a ? st.mDir : st.dir);
      out.push(['r', 'dx', split.toFixed(2)]);
      out.push(['b', 'dx', (-split).toFixed(2)]);
      // Warp flows smoothly with scroll position; slices re-cut in steps
      const fy = 0.007 * (1 + 0.35 * Math.sin(st.y * 0.0012));
      const fx = 0.0025 * (1 + 0.25 * Math.cos(st.y * 0.0009));
      out.push(['warpNoise', 'baseFrequency', `${fx.toFixed(5)} ${fy.toFixed(5)}`]);
      out.push(['sliceNoise', 'seed', String((Math.abs(Math.floor(st.y / cfg.sliceEvery)) % 500) + 1)]);
      return out;
    }

    /* Stretch for a given state: scale factors plus origin as a 0-1 fraction of the element */
    function stretchFor(st) {
      return { sx: 1 + st.m * cfg.mouseStretch, sy: 1 + st.a * cfg.stretch,
               ox: st.mDir > 0 ? 0 : 1, oy: st.dir > 0 ? 0 : 1 };
    }

    function apply(y) {
      const st = { a: amt, m: mAmt, dir, mDir, y };
      attrsFor(st).forEach(([key, name, v]) => k[key].setAttribute(name, v));
      const t = stretchFor(st);
      root.style.setProperty('--scan-stretch', t.sy.toFixed(3));
      root.style.setProperty('--scan-origin', t.oy * 100 + '%');
      root.style.setProperty('--scan-stretch-x', t.sx.toFixed(3));
      root.style.setProperty('--scan-origin-x', t.ox * 100 + '%');
    }

    function tick() {
      if (!alive) return;
      const y = getY(), d = y - lastY;
      lastY = y;
      if (d !== 0) {
        vel += (d - vel) * cfg.ease;
        amt = Math.min(Math.abs(vel) * cfg.sensitivity / 35, 1);
        dir = Math.sign(vel) || dir;
        dirty = true;
      } else if (cfg.release > 0 && amt > 0.001) {
        amt *= 1 - cfg.release; vel *= 1 - cfg.release; dirty = true;
      }
      if (mDX !== 0) {
        mVel += (mDX - mVel) * 0.15;
        mAmt = Math.min(Math.abs(mVel) * cfg.mouseSensitivity / 30, 1);
        mDir = Math.sign(mVel) || mDir;
        mDX = 0; dirty = true;
      } else if (cfg.release > 0 && mAmt > 0.001) {
        mAmt *= 1 - cfg.release; mVel *= 1 - cfg.release; dirty = true;
      }
      if (dirty) { apply(y); dirty = false; } // a held frame costs nothing
      raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick);

    return {
      cfg,
      /** Current distortion state: {a, m, dir, mDir, y} */
      state() { return { a: amt, m: mAmt, dir, mDir, y: getY() }; },
      /** A copy of the filter, set to a given state (defaults to the current one), for exports */
      filterFor(id, st) {
        const f = svg.querySelector('filter').cloneNode(true);
        f.id = id;
        const nodes = {};
        f.querySelectorAll('[data-k]').forEach(n => { nodes[n.dataset.k] = n; });
        attrsFor(st || this.state()).forEach(([key, name, v]) => nodes[key].setAttribute(name, v));
        return f;
      },
      /** Stretch for a given state: {sx, sy, ox, oy} */
      stretchFor(st) { return stretchFor(st || this.state()); },
      /** Change any setting live, e.g. drift.set({ warp: 200 }) */
      set(opts) { Object.assign(cfg, opts); dirty = true; },
      /** Snap everything back to clean */
      clean() { amt = vel = mAmt = mVel = 0; dirty = true; },
      /** Remove the effect entirely */
      destroy() {
        alive = false; cancelAnimationFrame(raf);
        global.removeEventListener('pointermove', onPointer);
        svg.remove(); style.remove();
        ['--scan-stretch', '--scan-origin', '--scan-stretch-x', '--scan-origin-x'].forEach(p => root.style.removeProperty(p));
      }
    };
  }

  global.ScannerDrift = { init, defaults: DEFAULTS };
})(window);
