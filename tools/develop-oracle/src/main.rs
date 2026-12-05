// SPDX-License-Identifier: MIT OR Apache-2.0
// Built against LightCraft (Copyright (c) 2026 ArtCraft Team and the LightCraft contributors,
// MIT OR Apache-2.0; MIT text in desktop/film-suite/src/image/develop/README.md).
//
// develop-oracle: renders the Develop reference cases (checks/fixtures/develop/<set>/cases.json)
// with LightCraft's CPU pipeline (storytold/lightcraft@0da998f24dfc03069d49867f8877af2bf7c51f94,
// MIT OR Apache-2.0). Usage: develop-oracle <source.png> <cases.json> <out-dir> [case-name...]
//
// Mapping of a case onto LightCraft's DevelopSettings, as LightCraft's UI sets them for a rendered
// (non-raw) file: Color Temp / Tint are relative (ui-egui/src/panels/edit.rs rel_to_k; wb.mode
// Custom, Tint passed through), grain seed 0, every other control is the LightCraft control of the
// same meaning (develop/src/controls.rs). The source is decoded by lightcraft-codecs to linear
// Rec.2020 and rendered at its own size (SourceInfo of a rendered file: as shot 6500 K / 0).
use lightcraft_develop::{DevelopSettings, Mask, MaskComponent, MaskOp, MaskShape, WbMode};
use lightcraft_geom::Point;
use lightcraft_pipeline::{RenderRequest, SourceInfo};
use serde_json::Value;
use std::path::Path;
use std::process::ExitCode;

fn rel_to_k(r: f64) -> f64 {
    1e6 / (1e6 / 6500.0 - r * 0.8)
}

fn num(v: &Value) -> Result<f64, String> {
    v.as_f64().ok_or_else(|| format!("not a number: {v}"))
}

fn points(v: &Value) -> Result<Vec<Point>, String> {
    v.as_array().ok_or("curve points: not a list")?.iter().map(|p| Ok(Point::new(num(&p[0])?, num(&p[1])?))).collect()
}

fn pt(v: &Value) -> Result<Point, String> {
    Ok(Point::new(num(&v[0])?, num(&v[1])?))
}

fn set_light(s: &mut DevelopSettings, k: &str, v: f64) -> Result<(), String> {
    let l = &mut s.light;
    match k {
        "exposure" => l.exposure = v,
        "contrast" => l.contrast = v,
        "highlights" => l.highlights = v,
        "shadows" => l.shadows = v,
        "whites" => l.whites = v,
        "blacks" => l.blacks = v,
        _ => return Err(format!("light.{k}")),
    }
    Ok(())
}

fn apply_group(s: &mut DevelopSettings, g: &str, vals: &serde_json::Map<String, Value>) -> Result<(), String> {
    for (k, v) in vals {
        match g {
            "light" => set_light(s, k, num(v)?)?,
            "color" => match k.as_str() {
                "temp" => {
                    s.wb.mode = WbMode::Custom;
                    s.wb.temp = rel_to_k(num(v)?);
                }
                "tint" => {
                    s.wb.mode = WbMode::Custom;
                    s.wb.tint = num(v)?;
                }
                "vibrance" => s.color.vibrance = num(v)?,
                "saturation" => s.color.saturation = num(v)?,
                _ => return Err(format!("color.{k}")),
            },
            "effects" => {
                let x = num(v)?;
                match k.as_str() {
                    "texture" => s.effects.texture = x,
                    "clarity" => s.effects.clarity = x,
                    "dehaze" => s.effects.dehaze = x,
                    "vignette" => s.vignette.amount = x,
                    "vigMidpoint" => s.vignette.midpoint = x,
                    "vigFeather" => s.vignette.feather = x,
                    "vigRoundness" => s.vignette.roundness = x,
                    "vigHighlights" => s.vignette.highlights = x,
                    "grain" => s.grain.amount = x,
                    "grainSize" => s.grain.size = x,
                    "grainRoughness" => s.grain.roughness = x,
                    _ => return Err(format!("effects.{k}")),
                }
            }
            "curve" => {
                let c = &mut s.curve;
                match k.as_str() {
                    "master" => c.master = points(v)?,
                    "red" => c.red = points(v)?,
                    "green" => c.green = points(v)?,
                    "blue" => c.blue = points(v)?,
                    "highlights" => c.highlights = num(v)?,
                    "lights" => c.lights = num(v)?,
                    "darks" => c.darks = num(v)?,
                    "shadows" => c.shadows = num(v)?,
                    "splitShadows" => c.split_shadows = num(v)?,
                    "splitMid" => c.split_mid = num(v)?,
                    "splitHighlights" => c.split_highlights = num(v)?,
                    "refineSaturation" => c.refine_saturation = num(v)?,
                    _ => return Err(format!("curve.{k}")),
                }
            }
            "grading" => {
                let x = num(v)?;
                let gr = &mut s.grading;
                match k.as_str() {
                    "blending" => gr.blending = x,
                    "balance" => gr.balance = x,
                    _ => {
                        let (region, field) = k.split_at(k.len() - 3);
                        let w = match region {
                            "shadows" => &mut gr.shadows,
                            "midtones" => &mut gr.midtones,
                            "highlights" => &mut gr.highlights,
                            "global" => &mut gr.global,
                            _ => return Err(format!("grading.{k}")),
                        };
                        match field {
                            "Sat" => w.sat = x,
                            "Hue" => w.hue = x,
                            "Lum" => w.lum = x,
                            _ => return Err(format!("grading.{k}")),
                        }
                    }
                }
            }
            "detail" => {
                let x = num(v)?;
                let d = &mut s.detail;
                match k.as_str() {
                    "sharpen" => d.sharpen_amount = x,
                    "sharpenMasking" => d.sharpen_masking = x,
                    "nrLuminance" => d.nr_luminance = x,
                    "nrDetail" => d.nr_detail = x,
                    "nrColor" => d.nr_color = x,
                    "nrColorDetail" => d.nr_color_detail = x,
                    "nrColorSmoothness" => d.nr_color_smoothness = x,
                    _ => return Err(format!("detail.{k}")),
                }
            }
            "mixer" => {
                let x = num(v)?;
                let (band, field) = k.split_at(k.len() - 3);
                let m = &mut s.mixer;
                let h = match band {
                    "red" => &mut m.red,
                    "orange" => &mut m.orange,
                    "yellow" => &mut m.yellow,
                    "green" => &mut m.green,
                    "aqua" => &mut m.aqua,
                    "blue" => &mut m.blue,
                    "purple" => &mut m.purple,
                    "magenta" => &mut m.magenta,
                    _ => return Err(format!("mixer.{k}")),
                };
                match field {
                    "Hue" => h.hue = x,
                    "Sat" => h.sat = x,
                    "Lum" => h.lum = x,
                    _ => return Err(format!("mixer.{k}")),
                }
            }
            _ => return Err(format!("unknown group {g}")),
        }
    }
    Ok(())
}

fn mask_of(i: usize, m: &Value) -> Result<Mask, String> {
    let mut out = Mask { id: i as u32 + 1, name: format!("Mask {}", i + 1), ..Default::default() };
    out.adjust.amount = m.get("amount").map(num).transpose()?.unwrap_or(100.0);
    out.invert = m.get("invert").and_then(Value::as_bool).unwrap_or(false);
    let a = &mut out.adjust;
    for (k, v) in m["local"].as_object().ok_or("mask local")? {
        let x = num(v)?;
        match k.as_str() {
            "temp" => a.temp = x,
            "tint" => a.tint = x,
            "exposure" => a.exposure = x,
            "contrast" => a.contrast = x,
            "highlights" => a.highlights = x,
            "shadows" => a.shadows = x,
            "whites" => a.whites = x,
            "blacks" => a.blacks = x,
            "texture" => a.texture = x,
            "clarity" => a.clarity = x,
            "dehaze" => a.dehaze = x,
            "hue" => a.hue = x,
            "saturation" => a.saturation = x,
            _ => return Err(format!("mask local {k}")),
        }
    }
    for c in m["components"].as_array().ok_or("mask components")? {
        let op = match c.get("op").and_then(Value::as_str).unwrap_or("add") {
            "add" => MaskOp::Add,
            "subtract" => MaskOp::Subtract,
            "intersect" => MaskOp::Intersect,
            o => return Err(format!("mask op {o}")),
        };
        let shape = match c["kind"].as_str() {
            Some("radial") => MaskShape::Radial {
                center: pt(&c["c"])?,
                rx: num(&c["rx"])?,
                ry: num(&c["ry"])?,
                angle: num(&c["angle"])?,
                feather: num(&c["feather"])?,
                invert: false,
            },
            Some("linear") => MaskShape::Linear { start: pt(&c["a"])?, end: pt(&c["b"])? },
            k => return Err(format!("mask kind {k:?}")),
        };
        out.components.push(MaskComponent { name: None, op, invert: c.get("invert").and_then(Value::as_bool).unwrap_or(false), shape });
    }
    Ok(out)
}

fn settings_of(case: &Value) -> Result<DevelopSettings, String> {
    let mut s = DevelopSettings::default();
    s.grain.seed = 0;
    for (g, vals) in case.as_object().ok_or("case: not an object")? {
        match g.as_str() {
            "name" => {}
            "masks" => {
                for (i, m) in vals.as_array().ok_or("masks: not a list")?.iter().enumerate() {
                    s.masks.push(mask_of(i, m)?);
                }
            }
            _ => apply_group(&mut s, g, vals.as_object().ok_or("group: not an object")?)?,
        }
    }
    Ok(s)
}

fn run() -> Result<usize, String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() < 3 {
        return Err("usage: develop-oracle <source.png> <cases.json> <out-dir> [case-name...]".into());
    }
    let bytes = std::fs::read(&args[0]).map_err(|e| format!("{}: {e}", args[0]))?;
    let dec = lightcraft_codecs::decode(&bytes, lightcraft_codecs::DecodeOptions::default()).map_err(|e| e.to_string())?;
    let src = dec.to_working();
    let (w, h) = (src.width, src.height);
    let cases: Value = serde_json::from_str(&std::fs::read_to_string(&args[1]).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let only = &args[3..];
    let out_dir = Path::new(&args[2]);
    std::fs::create_dir_all(out_dir).map_err(|e| e.to_string())?;
    let info = SourceInfo::default();
    let mut n = 0;
    for case in cases.as_array().ok_or("cases: not a list")? {
        let name = case["name"].as_str().ok_or("case without name")?;
        if !only.is_empty() && !only.iter().any(|o| o == name) {
            continue;
        }
        let s = settings_of(case).map_err(|e| format!("{name}: {e}"))?;
        let r = lightcraft_pipeline::render(&src, &info, &s, &RenderRequest::fit(w, h));
        if (r.image.width, r.image.height) != (w, h) {
            return Err(format!("{name}: output {}x{}", r.image.width, r.image.height));
        }
        let rgb: Vec<u8> = r.image.data.iter().flat_map(|p| [p[0], p[1], p[2]]).collect();
        let img = lightcraft_codecs::encode::EncodeImage::new(w as u32, h as u32, 3, lightcraft_codecs::encode::Samples::U8(&rgb));
        let png = lightcraft_codecs::encode::encode_png(&img, &Default::default()).map_err(|e| e.to_string())?;
        std::fs::write(out_dir.join(format!("{name}.png")), png).map_err(|e| e.to_string())?;
        n += 1;
    }
    Ok(n)
}

fn main() -> ExitCode {
    match run() {
        Ok(n) => {
            println!("rendered {n} cases");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("develop-oracle: {e}");
            ExitCode::FAILURE
        }
    }
}
