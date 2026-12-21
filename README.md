# Scanner Drift

Scroll- and mouse-driven scanner distortion for any HTML element, inspired by scanner art and photocopier glitch.

- **Scroll** warps elements into S-curves, cuts them into shifted slices, stretches them and leaves crisp echo trails.
- **Move the mouse** left or right to stretch and echo elements sideways.
- **The distortion holds** where you leave it. Scroll gently to settle it, or call `drift.clean()`.

`index.html` is a playground with two modes. Visitors type their own words (as typed, uppercase or lowercase) and add their own images, which stay in their browser and are never uploaded.

- **Drift**: the SVG filter effect above, applied to live HTML.
- **Scan**: a true slit-scan. Scrolling moves a scan head down a canvas, copying one row at a time while the source follows the mouse with a lag and a slow wobble, so moving while it scans bends what it captures. Inspired by Juan Fuentes' [Warp Text Scan](https://codepen.io/JuanFuentes/pen/xNwbbW).

Both modes export what's on screen as **PNG, JPG, SVG, PDF or an animated GIF**. In Drift mode the SVG is real vector text and images carrying the filter; in Scan mode the SVG wraps the full-resolution scan, since a scan is pixels by nature.

## Use it on a page

```html
<h1 data-scan>Anything you want to distort</h1>
<img data-scan src="photo.jpg" alt="">

<script src="scanner-drift.js"></script>
<script>
  const drift = ScannerDrift.init({
    warp: 140,          // smooth S-curve warp, px
    slice: 70,          // stepped row shifts, px
    streak: 14,         // sideways smear inside streak bands, px
    echo: 18,           // vertical echo spacing at full scroll speed, px
    stretch: 0.25,      // extra height at full scroll speed
    mouseStretch: 0.2,  // extra width at full mouse speed
    mouseEcho: 26,      // sideways echo spacing at full mouse speed, px
    split: 6,           // RGB fringe, px
    release: 0          // 0 = hold; 0.01–0.1 = fade back to clean
  });

  drift.set({ warp: 220 }); // change settings live
  drift.clean();            // snap back to clean
  drift.destroy();          // remove the effect
</script>
```

All options are optional. Pass `selector` to target something other than `[data-scan]`, and `scroller` if the page scrolls inside an element instead of the window.

## Files

| File | What it is |
| --- | --- |
| `scanner-drift.js` | The Drift effect. Drop-in, no dependencies. |
| `slitscan.js` | The Scan effect: `ScannerSlit.init({ canvas, source })`, then call `setHead(y)` each frame. |
| `export.js` | PNG, JPG, SVG, PDF and GIF export for both effects. |
| `vendor/` | [jsPDF](https://github.com/parallax/jsPDF) and [gifenc](https://github.com/mattdesl/gifenc), both MIT licensed, loaded only when someone exports a PDF or GIF. |

## Notes

- No dependencies. Works in current Chrome, Edge, Firefox and Safari. Safari renders SVG filters more slowly, so use it on a handful of elements, not whole pages.
- `data-scan` elements get a CSS `filter` and `transform`, so `position: fixed` or `sticky` children inside them stop behaving that way. Keep it off nav bars.
- Turned off automatically when the visitor has reduced motion enabled.

By [Ash Cunningham](https://ashcunningham.com).
