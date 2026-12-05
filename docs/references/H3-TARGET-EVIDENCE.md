# MiniMax H3 target evidence

This file separates documented facts, local observations, and implementation choices. It is not a substitute for re-checking upstream documentation when the target is upgraded.

## Documented upstream facts

Sources:

- `https://huggingface.co/MiniMaxAI/MiniMax-H3`
- `https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md`
- `https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_reference_en.md`

Facts recorded from those documents on 2026-08-04:

- H3 output supports 4–15 seconds at 24 fps.
- H3 supports a wide range of aspect ratios, explicitly including 21:9, 16:9, 4:3, 1:1, 3:4, and 9:16.
- H3-Base produces approximately 768p output; the separate H3-Regenerate-2K stage is required for the documented 2K pipeline.
- The documented complete pipeline is `H3-Context-IR → H3-Base → H3-Regenerate-2K`.
- Context-IR and Regenerate-2K were not included in the open-weight release inspected here.
- Base prompting supports explicit audiovisual timelines using `[Shot N]`, increasing cut timestamps, visible actions/state changes, camera movement, `overall_soundscape`, and `non_diegetic_music`.
- Prompt details should correspond to something visible or audible.

## Verified local observations

- Local server: `http://127.0.0.1:8188`.
- Installed official editor template is pinned as `official-editor-template.json` with its SHA-256 in the manifest.
- The editor template is not the API graph accepted by `POST /prompt`.
- `workflow-api.json` is a normalized copy of an API graph recovered from a successful local H3 history entry. Artist prompt and mutable literals were replaced; graph topology was not intentionally changed.
- Graph has 18 API nodes and 17 unique classes.
- Duration source is node `105:111`; node `105:107` calculates an aligned frame count.
- Prompt is node `105:104.inputs.prompt`.
- Seed literal source is `124.inputs.value`; `105:15.inputs.noise_seed` remains linked to node 124.
- Resolution source is node `115`; multiple is fixed at 32.
- Save output node is `92` and current successful history exposes MP4 descriptors beneath an `images` output key.
- A prior local output `MiniMax_H3_00018_.mp4` was 1376×768 at 24 fps. This is historical evidence, not a validation of a future Studio-compiled graph.
- ComfyUI has no public validation-only submit endpoint: a valid `POST /prompt` queues work immediately.

## Approved implementation choices

- Provider/connection ID: `comfyui-local`.
- Target ID: `minimax-h3-t2v`.
- Only loopback HTTP endpoints are accepted in v1.
- H3 receives artist-authored prompt text literally; Studio does not emulate Context-IR or silently rewrite prompts.
- The pinned target exposes the six upstream-documented ratio families above using the exact local `ResolutionSelector` labels.
- The only approved resolution preset is the pinned Base workflow value `1.0` megapixel. A lower-resolution probe was not assumed.
- Only manifest-declared graph pointers may change.
- Model stack is fixed by the target manifest rather than exposed as arbitrary checkpoint choices.
- Static health checks are distinct from actual inference health.

## Working hypotheses—not architecture facts

- “FLUX as director, H3-Base as executor” is a useful prompting heuristic from testing, not a provider architecture or documented model fact.
- The user has not observed obvious semantic leakage from hard cuts so far; continued testing is appropriate, but leakage is not treated as a known defect.
