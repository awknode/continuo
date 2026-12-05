# Continuo source

Continuo is a film studio inside [Hermes Agent](https://github.com/NousResearch/hermes-agent): write the script, make
pictures and video takes on your own GPU, cut them to music and render the film, with Hermes working in the same
project. This branch (`dev`) is its source code. MIT licence.

## Source and package

One repository, two branches:

| Branch | What it holds | For |
| --- | --- | --- |
| `dev` (this branch) | source: code, tests, checks, tools | contributors; pull requests go here |
| [`main`](https://github.com/realartsbro/continuo/tree/main) | the built package | users: `hermes plugins install https://github.com/realartsbro/continuo` |

The package on `main` is built from `dev` by `scripts/build-catalog.py`. It carries only what Hermes loads (backend,
bundled desktop page, workflows, licences) and its own README (made from `catalog/README.template.md`). `main` is
generated: never edit it and never open a pull request against it. If you only want to use Continuo, install the
package; you do not need this branch.

```bash
git clone --branch dev https://github.com/realartsbro/continuo
```

## Layout

| Folder | What is in it |
| --- | --- |
| `backend/film-suite/` | Python plugin: agent tools, routes, generation adapters, project storage |
| `desktop/film-suite/src/` | desktop page source; `desktop/film-suite/plugin.js` is generated from it |
| `workflows/` | pinned ComfyUI workflows, their manifests and `model-sources.json` |
| `tests/backend/` | backend tests (pytest) |
| `checks/` | renderer behaviour checks (Node, fake I/O) |
| `scripts/`, `tools/` | installer, package build, bundle build, proofs |
| `ci/` | pinned packages and the scripts the GitHub workflows run |
| `docs/` | architecture, reference notes, README pictures |

[AGENTS.md](AGENTS.md) is the map for a change; [DESIGN.md](DESIGN.md) is the binding design system.

## Run it from source

You need Hermes Agent `>=0.22.7` with the desktop app, Python 3.11 or newer (Hermes' own Python), Node 22 or newer and
ffmpeg. The installer copies the plugin from a clean, committed checkout into a Hermes home. It refuses a dirty tree,
backs up every file it replaces and can roll back. It never copies model files, renders or user state.

Try it against a sandbox Hermes home first, so your own setup is not touched:

```bash
export HERMES_HOME="$HOME/continuo-sandbox/hermes-home"     # a new, empty folder
python scripts/install-local.py --dry-run                     # show what would be copied, change nothing
python scripts/install-local.py                               # install into $HERMES_HOME
python scripts/install-local.py --rollback                    # restore the previous install
```

On Windows use a native path, for example `HERMES_HOME=C:/Users/artist/continuo-sandbox/hermes-home`. After an
install, restart the Hermes gateway (routes mount at startup) and reload desktop plugins; the installer does neither.
Leave `HERMES_HOME` unset only when you mean to install into your real Hermes home.

The desktop bundle needs the Node packages that Hermes ships (found through `HERMES_AGENT_ROOT`, see
`tools/node-packages.cjs`). After a change under `desktop/film-suite/src/`, rebuild with `node tools/build.cjs` and
commit the source and the bundle together; never edit `plugin.js` by hand.

## Tests

Each backend test belongs to one tier (`tests/conftest.py`, `tests/tiers.txt`):

| Tier | Needs | In CI |
| --- | --- | --- |
| `core` | the packages in `ci/requirements.txt` | Linux, Windows, macOS |
| `media` | ffmpeg and ffprobe | Linux |
| `hermes` | a Hermes Agent checkout at the pinned commit (`HERMES_AGENT_ROOT`), its Node packages, ffmpeg | Linux |
| `local` | a GPU, ComfyUI, model files, an installed engine, private material or a browser UI run | never; run by hand |

```bash
python -m pip install --require-hashes --no-deps -r ci/requirements.txt
CI_SCRATCH=/tmp/continuo-tests bash ci/run-tier.sh "core"            # what every CI platform runs
CI_SCRATCH=/tmp/continuo-tests bash ci/run-tier.sh "core or media"   # with ffmpeg
```

`ci/run-tier.sh` points the Hermes home, the local records and the temp folder at `CI_SCRATCH`, so a test run never
writes into your own Hermes home. The `hermes` tier is set up the way `.github/workflows/ci.yml` does it. Known red
tests are listed with their cause in `tests/known-failures.txt`: they still run and are reported, but do not fail the
run. Renderer checks: `bash checks/run-bundle-parity.sh --fast`.

Before every pull request, run the privacy guard: `python checks/privacy-guard.py`.

## What the code does and does not do

- ComfyUI is reached at a local address (`127.0.0.1:8188` by default, or the address set in the plugin settings).
  Health checks are static: `inference_tested` is always false, and the page never calls a model ready from
  reachability alone.
- Only one Continuo job runs on ComfyUI at a time. A ComfyUI version outside a workflow's tested set blocks submission
  until it has been tested.
- No test sends a real or paid generation. Do not submit one just to test reachability: a valid `POST /prompt` queues
  work at once.
- Old projects, job records and recipes stay readable; a migration copies, it never deletes an artist's work.

## Model licences

No weights ship with Continuo; `workflows/model-sources.json` records each file, its hash and the licence on its model card. Video upscale:

- **RelayVSR** x2 / x4 and the Flash VAEs (`relayvsr_x2_lightx2v_int8_convrot`, `relayvsr_x4_int8_convrot`, `relayvsr_flash_vae_x2_fp32`, `relayvsr_flash_vae_x4_fp32`; Comfy-Org/RelayVSR): Apache-2.0. Default video upscaler (`relayvsr-video-upscale-v1`); SeedVR2 stays for pictures.
- **P-H3-Image** (PrunaAI, LoRA `p-h3-image_lora_bf16`, text encoder `p-h3-image_text_encoder_int8_convrot`, VAE `p-h3-image_vae_int8_convrot`; PrunaAI/P-H3-Image-Comfy) on the MiniMax H3 FL2VA transformer: MiniMax H3 Community License Agreement (not licensed in the EU, the UK, the Republic of Korea and the USA without a separate MiniMax licence; products show "MiniMax H3"; outputs may not train other models). The text encoder's Qwen3-VL parts are Apache-2.0. Image Create and Edit (`p-h3-image-lora-t2i-v1`, `p-h3-image-lora-edit-v1`); the pinned workflows are modified from PrunaAI's LoRA workflows.
- **MiniMax-H3-Image** (MiniMax, `minimax_h3_image_pruned_int8_convrot`, VAE `minimax_h3_image_vae_fp16`; Comfy-Org/MiniMax-H3-Image) with the MiniMax H3 text encoder `qwen3vl_32b_minimax_h3_nvfp4_awq`: MiniMax-H3-Image Community License Agreement (not licensed in the EU, the UK, the Republic of Korea and the USA; a separate MiniMax authorisation above USD 1 M annual revenue or for a hosted service; products show "MiniMax-H3-Image"). Image Create (`minimax-h3-image-create-v1`); the pinned workflow is a recipe on ComfyUI core nodes.

Third-party code: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md), never in
a public issue. Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Links

- Package and user guide: <https://github.com/realartsbro/continuo>
- Hermes Agent: <https://github.com/NousResearch/hermes-agent> · documentation: <https://hermes-agent.nousresearch.com/docs>
