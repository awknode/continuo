# Develop reference renders

`checks/develop-engine.cjs` renders every case of a set with the Develop engine (WebGL2, in
Chromium) and compares it with that set's approved reference: per case, |Δ| over R, G, B in 8-bit
levels, mean ≤ 0.02, 99.9th percentile ≤ 1, max ≤ 2.

| Set | Source | References |
| --- | --- | --- |
| `chart/` | a synthetic chart (ramps, saturated hues, thin lines on blocks), 600 × 150 | one PNG per case of `chart/cases.json` |
| `portrait/` | shot 2 of the sample film (`catalog/sample-film-src/shot-02.jpg`, an AI picture), cropped and resampled to 299 × 384 by `tools/develop-oracle/portrait_source.py` (Lanczos, stated box, PNG without text or EXIF chunks) | one PNG per case of `portrait/cases.json` |

A case names our controls (`light`, `color`, `effects`, `curve`, `grading`, `detail`, `mixer`,
`masks`), as the picture document stores them.

## The oracle

The references are renders by LightCraft's CPU pipeline (`lightcraft-pipeline`) at
`storytold/lightcraft@0da998f24dfc03069d49867f8877af2bf7c51f94` (v0.8.0, MIT OR Apache-2.0),
made by `tools/develop-oracle` (MIT OR Apache-2.0, like LightCraft). It maps a case onto
LightCraft's `DevelopSettings` as LightCraft's UI sets them for a rendered (non-raw) file:

- Color Temp / Tint are relative: `wb.mode` Custom, `wb.temp = rel_to_k(temp)` with
  `rel_to_k(r) = 1e6 / (1e6 / 6500 − 0.8·r)` (`ui-egui/src/panels/edit.rs`), Tint passed through;
- grain seed 0;
- every other control is LightCraft's control of the same meaning (`develop/src/controls.rs`):
  Sharpening → `detail.sharpen_amount`, Vignette → `vignette.*`, Grain → `grain.*`, a mask's
  Amount → `adjust.amount`, radial `c` / linear `a`, `b` → centre / start, end;
- the source is decoded by `lightcraft-codecs` to linear Rec.2020 and rendered at its own size,
  as a rendered file (as shot 6500 K / 0).

The harness is proven on both sets: it reproduces the committed chart references (121 / 121
cases within the tolerance, 89 of them bit for bit) and reproduced the portrait set's earlier
references from their earlier source (117 / 117) before that source was replaced.

## Regenerating the references

Needs git, Rust (stable, 1.90 or later) and Python with Pillow and NumPy.

```sh
git clone https://github.com/storytold/lightcraft.git lightcraft
git -C lightcraft checkout 0da998f24dfc03069d49867f8877af2bf7c51f94
mkdir -p lightcraft/apps/develop-oracle
cp -r tools/develop-oracle/Cargo.toml tools/develop-oracle/src lightcraft/apps/develop-oracle/
(cd lightcraft && cargo build --release -p develop-oracle)   # later builds: add --offline
ORACLE=lightcraft/target/release/develop-oracle              # .exe on Windows

# prove the build on the chart first: every case must pass
$ORACLE checks/fixtures/develop/chart/source.png checks/fixtures/develop/chart/cases.json out/chart
python tools/develop-oracle/compare.py checks/fixtures/develop/chart out/chart

# then render a set into the tree (here: the portrait, source included)
python tools/develop-oracle/portrait_source.py checks/fixtures/develop/portrait/source.png
$ORACLE checks/fixtures/develop/portrait/source.png checks/fixtures/develop/portrait/cases.json checks/fixtures/develop/portrait
```

`develop-oracle <source.png> <cases.json> <out-dir> [case-name …]` renders every case (or only
the named ones) to `<out-dir>/<name>.png`. The `apps/` folder is a member of LightCraft's
workspace, so the oracle builds against LightCraft's own `Cargo.lock` (Cargo adds only the
oracle's own entry). New references are looked at and approved before they are committed;
tolerances are never loosened to pass (see `desktop/film-suite/src/image/develop/README.md`).
