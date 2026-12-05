# image/develop

Non-destructive develop engine of the Edit view: one WebGL2 pass, float math in linear
Rec.2020, our own document (`develop-doc.js`, schema `studio.image-develop/1`).

## Read only this first

- `develop-engine.js`: the pass (decode → groups → gamut map → encode).
- `develop-doc.js`: values, clamping, per-group process versions.
- `groups/<group>.js`: one control group = controls, GLSL stage, CPU planes it needs.

Fast gate: `node checks/develop-engine.cjs` (needs `CHROME_EXE`, `NODE_PATH`).

## Rules

1. **Our spec is the contract.** Each group lists its controls (range, unit, default). The
   document stores only these values; no other engine's types or field names.
2. **One module per group, one interface.** A better algorithm replaces one group file.
   Document, UI, masks, undo and agent tools do not change.
3. **Approved references are the quality bar.** `checks/fixtures/develop/<set>/` holds a source,
   `cases.json` and one expected PNG per case. A change that moves pixels must come with new
   references that were looked at and approved; never loosen the tolerances to pass.
4. **Process versions.** A group's process number is stored per picture. A new algorithm is a
   new process number; old pictures keep theirs until the artist updates them.
5. **Provenance per group** (below): where the formulas come from, licence, revision.

## Provenance

| Group | Source | Licence | Revision |
| --- | --- | --- | --- |
| Light (process 1) | LightCraft `pipeline/src/tone.rs` (`ToneMap::display_hdr`, SDR), `finish.rs` (local tone), `local.rs` (edge-aware base), `raster/src/{blur,resample}.rs` | MIT OR Apache-2.0 | `storytold/lightcraft@0da998f` |
| Color (process 1) | White balance: `ui-egui/src/panels/edit.rs:47-75` (relative Temp/Tint of rendered files, −100..100; `rel_to_k`: K = 1e6 / (1e6/6500 − 0.8·temp), Tint passed through), `pipeline/src/local.rs:30-47` (`wb_matrix_for`: Bradford from as-shot 6500 K / 0 to the chosen white, neutral luminance kept), `color/src/cct.rs:11-118` (Kim et al. locus, tint ⟂ locus in CIE 1960 uv, `TINT_SCALE` 3000), `color/src/lib.rs:153-165` (Bradford). Vibrance / Saturation: `pipeline/src/colorops.rs:179,196-213` (OkLab chroma scale, skin hue = sRGB HSV 25°), `color/src/perceptual.rs:7-69` (OkLab). Order: `pipeline/src/lib.rs:470-475` (WB in scene linear before exposure; the edge-aware base is built after WB, `local.rs:522-531`), `finish.rs:533-548` (vibrance / saturation after the tone map, before the gamut map) | MIT OR Apache-2.0 | same |
| Grading (process 1) | `pipeline/src/colorops.rs:149-153` (`wheel`: OkLab offset of strength 0.09 at the OkLCh hue of the pure sRGB HSV hue, lightness 0.12), `colorops.rs:250-266` (`grade`: shadow / highlight weights by OkLab lightness, split `0.5 − 0.25·balance`, width `0.15 + 0.5·blending`; Global always), after vibrance / saturation in the colour stage (`finish.rs:548`); ranges `develop/src/controls.rs:229-242` | MIT OR Apache-2.0 | same |
| Color Mixer (process 1) | `pipeline/src/colorops.rs:19-49` (`band_hues`: the eight band centres `develop/src/settings.rs:394` MIXER_HUES as OkLCh hues of pure sRGB HSV colours; `band_weights`: raised cosine between neighbouring bands, summing to 1), `colorops.rs:216-228` (hue `+ Δh·min(c/0.12, 1)`, chroma `· (1 + sat)`, lightness `+ Δl·min(c/0.12, 1)·√max(l, 0.05)`), scales `colorops.rs:162-164` (hue ±0.5 rad, lightness ±0.18); first in the colour stage, before vibrance / saturation (`colorops.rs:216-239`); ranges `develop/src/controls.rs:197-220` | MIT OR Apache-2.0 | same |
| Detail (process 1) | `pipeline/src/finish.rs:246-247` (amount / 150, masking / 100), `finish.rs:503-515` (EV delta `amount·1.3·clamp(det, ±0.8)·mask` on the texture band, mask `smooth(0.25m, 0.25m + 0.15, |det|)`); ranges `develop/src/controls.rs:255-258`. Radius / Detail exist in LightCraft's settings but its pipeline never reads them: not offered | MIT OR Apache-2.0 | same |
| Tone Curve (process 1) | Parametric curve: `pipeline/src/finish.rs:24-56` (`curve_luts`: four raised-cosine regions bounded by the splits, 1024 entries, kept monotone), applied on encoded values after the gamut map and before grain, `finish.rs:628-639`; Refine Saturation `finish.rs:729-740`; ranges and defaults `develop/src/controls.rs:187-194`. Point curves (`color/src/spline.rs`, monotone Hermite) come with their editor | MIT OR Apache-2.0 | same |
| Effects (process 1) | Dehaze `pipeline/src/finish.rs:449-461` with the dark channel and airlight of `local.rs:466,615-628`; Clarity `finish.rs:495-501` (guided base, eps 0.8 EV², 1.2 % of the long edge) and Texture `finish.rs:503-511` (Gaussian, 0.18 %), radii `local.rs:503-512`; Vignette `finish.rs:71-85,555-582` (display linear, whole frame, highlight priority); Grain `finish.rs:91-106,221-224,640-651` (encoded output; our seed is stable per picture, references use seed 0); defaults `develop/src/settings.rs:591-611` | MIT OR Apache-2.0 | same |
| Colour constants | LightCraft `color` crate (sRGB → Rec.2020 matrices, luma weights) | MIT OR Apache-2.0 | same |

Color's Temp and Tint are relative (0 = the picture as rendered), as LightCraft and Lightroom show
them for non-raw files; the absolute Kelvin scale of raws is not part of this group. The oracle maps
a case's `color` exactly as LightCraft's UI does (`wb.mode` custom, `wb.temp` = `rel_to_k(temp)`).

References are rendered with LightCraft's CPU pipeline at that revision and approved by eye;
`tools/develop-oracle` (in this repository, not in the plugin) regenerates them from a LightCraft
checkout at that commit: see `checks/fixtures/develop/README.md`.

Known limit of the gate: the short highlight shoulder (display 0.95–1.05) moves at most about
one 8-bit level between nearby formulas, below the tolerance.

### LightCraft licence (MIT)

```
MIT License

Copyright (c) 2026 ArtCraft Team and the LightCraft contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
