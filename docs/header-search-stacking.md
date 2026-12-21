# Header above the sticky search fill

## Symptom

Android 0.3.2, no notch, page not scrolled: the first line of a page title (for example
`设置` on Settings) is cut horizontally. A screenshot showed the glyphs half-covered by a
background-coloured band, not missing font glyphs. The same fill also covers the meal/date
pills at the top of `/add`.

## Root cause

`src/app/globals.css`:

```css
.fb-search { position: sticky; top: calc(var(--sat) + 4px); z-index: 6; ... }
.fb-search::before {
  content: "";
  position: absolute;
  z-index: -1;
  inset-inline: -12px;
  top: calc(-4px - var(--sat));
  bottom: 0;
  background: var(--bg);
}
.hdr { display: flex; ... } /* no stacking context */
```

`.fb-search` creates a stacking context with `z-index: 6`. Its `::before` has `z-index: -1`
inside that context, so it paints behind the search field but still above earlier siblings
with no stacking context, including `.hdr` and `.fs-where`. The pseudo-element starts at
`top: calc(-4px - var(--sat))` and uses the page background, so it covers the lower part of
anything that reaches into that `sat+4` band.

On 0.3.2 the Android target SDK is 36; Android 15+ runs the WebView edge-to-edge and
reports the status-bar height as `safe-area-inset-top` even on a device without a notch
(the reported device was around 24 px; the local check used 34 px). On a non-edge-to-edge
configuration `--sat` can be 0, and this particular overlap does not happen.

`.hdr h1 { line-height: 1.06 }` also leaves little room for CJK glyphs, but the hard
horizontal cut in the screenshot was the background overlay, not the line box.

## Fix

The header and the add-page pills now paint above the sticky search:

```css
.hdr, .page-in > .fs-where { position: relative; z-index: 7; }
```

The `>` matters: `FoodSheet` also uses `.fs-where` inside a `.sheet`, and the sheet header
must keep covering those pills. Only the page-level row is elevated.

The status-bar fill still paints under the search; content above the search paints above
it. The header/pills scroll away normally, and the search remains sticky at
`calc(var(--sat) + 4px)`.

## Verification

The manual check below used the local web build on Settings with `--sat: 34px` and root font
size `150%` (the app's maximum is 140%; 150% was extra margin). `e2e/header-stacking.spec.ts`
uses `--sat: 24px` and the app's actual `140%`, and reads the fill gap from
`--search-fill-gap`, so the two run the same contract at different geometries. The spec also
checks the light and dark themes.

- h1 `设置` rect: `top 101.0`, `bottom 148.7`
- search rect: `top 166.7`; its fill starts at `166.7 - 4 - 34 = 128.7`, which would cover
  the lower part of the title without the header stacking context
- with the fix, the title stays fully visible
- scroll `100`: the title is still in the viewport (`h1 bottom 48.7`) and the search has
  not stuck yet (`top 66.7`); the header is above the fill
- scroll `140`: the search is stuck at `sat+4`; the header bottom is still up to
  `sat-14` px visible, now painting above the fill instead of being covered. This is the
  accepted overlap: the header is leaving, the search is arriving.
- scroll `160`: the header is fully out (`bottom < 0`)

The add page has the same geometry: `.page-in > .fs-where` is 44 px tall, the gap to the
search is 12 px, so the `sat+4` fill overlaps the lower `sat-8` px of the pills; with
`z-index: 7` the page-level pills stay visible. The same class inside a sheet is not
elevated.

`e2e/header-stacking.spec.ts` covers the stacking contract with computed z-index, the
geometric overlap, and the sticky position. It does not use a screenshot baseline: the fill
is painted by a `pointer-events: none` pseudo-element, so `elementFromPoint` cannot see the
occlusion; a pixel/screenshot baseline would be needed for a true visual assertion.

## Future changes

- The fill extends `sat+4` above the search. Any content that can sit in that band needs a
  stacking context above 6 (or the fill must be redesigned). The header and the page-level
  `.fs-where` are the current cases; add the same rule if another control is placed there.
- Do not remove the fill to fix the title: it exists so the food list does not scroll behind
  the status bar/clock.
- If CJK glyph overflow appears after a font change, raise `.hdr h1` line-height (1.15-1.2)
  as a separate, visual-only change.
- A fixed status-bar strip (`position: fixed; top: 0; height: calc(var(--sat) + 4px)`)
  would avoid per-element z-index rules, but it needs a check for page-transform transitions
  and for FoodBrowser inside a Sheet; the current z-index approach is smaller.
