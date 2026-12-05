# Release run

One command, kept in the repository, run before every push. It checks every local model target of Continuo against
a live ComfyUI and sends one real job per target through the page's routes and through Hermes' tools. Three versions
(1.0.0, 1.1.0, 1.1.1) shipped with a green suite while a plain "make a picture" was refused on seven Create models on
ComfyUI 0.45: every test replayed recorded engine answers. This run closes that gap. A proof belongs to the engine
version it was made on, so the JSON records that version.

## The command

```
python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <result folder> --phase A
python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <result folder> --phase B,C --max-jobs 64 --dry-run
python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <result folder> --phase B,C --max-jobs 64
```

Every local target has a job: 32 targets, 64 jobs in B and C (image 38, video 14, audio 12) and 46 uploads to
ComfyUI's `/upload/image` (one picture or crop per edit, the voice clip per clip voice, the keyframe still, and each
continuation source take staged as a pair: mp4 + `.mctx.safetensors`). `--dry-run` ends with these numbers and the
model files each job loads (`JOBS ...` and `MODELS <target>: ...` lines); read them before a real run on a shared GPU.

`--tree` takes a worktree or a built catalog tree (`scripts/build-catalog.py --out`). Use Hermes' Python (the one that
runs the plugin). Unset any proxy variables first. The run never uses them for the engine.

| Phase | What it does | Engine calls | Time |
|---|---|---|---|
| A | asks the product's own readiness for every target (image, video, audio; local only, never paid or subscription) | GET only | seconds |
| B | one smallest job per target through the routes the desktop page calls, in a fresh project under `--out` | append to the queue | minutes |
| C | the same job through the registered Hermes tool handlers (`agent_tools.py`), in a second fresh project | append to the queue | minutes |

Selection: `--phase A|B|C` (or a list), `--only <target,...>`, `--kind image,video,audio`. A job that continues the
result of another job of the same phase brings that job along (logged as `selected too: ...`).

## The jobs

| Target group | Job (page route and agent tool alike) | Result checked |
|---|---|---|
| Create and catalog edit workflows | `workflow-submit` with the smallest controls; edits on one imported 512x512 PNG | the picture decodes at the size the job answered |
| Krea 2 producer | `/projects/image-producer/submit` with the product's default render spec | 512x512 picture |
| Area edits (7) | `/image/edit`: an imported 512x512 PNG and a 128x128 mask in the middle (Box: one box), the family's first offered operation of fill, replace, restyle, relight, box | `/image/edit/result` patch and composite decode at 512x512 |
| H3 t2v, sampling, Frames, References | `/submit`, shortest duration | ffprobe length; t2v takes must carry their `.mctx` sidecar |
| Extend, Prepend | `/submit` on this phase's t2v take | new frames of the poll's `continuation` |
| Bridge (Fill gap) | `/submit` between this phase's t2v take and its extension (one picture size, as the product requires) | as above |
| Voice from a description | `/voice/generate` of one line | the FLAC has sound |
| Clip voices (2) | `/voice/import` of this phase's `omnivoice-design-v1` take as a clip (words = its line), then `/voice/generate` | as above |
| Music (3) | `/music/gen/generate`, smallest length | ffprobe length |

A job whose source job did not come back in the same phase is `blocked` and names that job; it sends nothing.
Order: image jobs first, then video, then audio; inside each kind the jobs that load the same first model run back to
back (fewer model swaps), and a job always runs after the job it continues.

## Order before a push

1. Phase A before the suite. A red row means the product and the live engine disagree. Fix it before running anything else.
2. The suite, the gate, the build.
3. Phases B and C before the package check. Run `--dry-run` first and read the job list.
4. Package check, sandbox installs, push.

## Rules on a shared engine

The artist works in the same ComfyUI, so the run follows these rules:

- It only appends to the queue. It never interrupts, frees, deletes, clears, reorders or restarts anything. The product itself frees engine memory before a P-H3-Image job when the queue is empty (`routes/image/workflow_1.py`, `free_first`). The run withholds that call and records each withheld call in `product_free_calls_withheld`. `--allow-product-free` lets the product free as it does for a user.
- It reads `/queue` before every submit. While more than `--max-pending` (default 3) jobs are waiting, it waits.
- It keeps at most one of its own jobs in the queue at a time.
- It checks a target's model files through the engine before the first submit. When a file is missing, the target is skipped and the reason is named. Nothing is substituted.
- `--max-jobs` caps the jobs one invocation may send. The default is 0, so the caller must raise it explicitly.
- `--dry-run` prints every job it would send and sends none.
- The ledger `<out>/release-run-ledger.json` records the ids of each job before it is submitted. A rerun with the same `--out` polls those ids again and never submits a duplicate.
- The run sets its own Hermes home (`<out>/hermes-home`) and its own records base (`LOCALAPPDATA=<out>/machine-local`) before it loads the product, so the product's machine-local records of its throwaway projects (job authors, voice and music state, footage indexes, model hashes) stay under `--out` and never reach the records of the machine that runs it; the Hermes agent code is found from `HERMES_AGENT_ROOT` or the starting `LOCALAPPDATA`.
- Music and voice after a kill: their take queue lives inside the plugin process, so the product reads a take of a
  stopped run as stopped. The ledger keeps the engine prompt id of each music and voice job as soon as the engine lists
  it (new in `/queue` or `/history` since the submit, sent by the product's client id). A rerun asks the engine by that
  id (GET `/queue`, GET `/history/<id>`) and reports `interrupted` with where the first job stands: still running,
  waiting, finished, failed or gone. It never sends a second job on its own. `--retry-interrupted` sends it again,
  once, only when the engine shows the first job finished, failed or gone (or, with no id recorded, no job of the
  product's client queued).

## Result

`<out>/release-run.json` carries the engine address, the ComfyUI version, the plugin version and commit, the date and
one row per target. Each cell (A, B, C) holds:

- `ok` and `kind`
- the full refusal answer
- the tool trail
- the product job id
- the measured output (picture size, take or clip length, from ffprobe or PIL)
- seconds

`<out>/release-run.md` is the short table: target, kind, ready on engine \<version\>, page job, agent job, seconds,
reason.

Failure kinds:

- `not_ready`: the product names a cause.
- `refusal_without_cause`: a refusal that names nothing. This is a failure of its own.
- `refused`
- `skipped`: not ready on the engine.
- `timeout`
- `bad_output`: the file is missing, does not decode, or has the wrong size or length.
- `capped`
- `blocked`: the job continues the result of another job of the phase, which did not come back (named).
- `interrupted`: a music or voice job of a stopped run (see the shared-engine rules).
- `no_live_check`: the product answers readiness from a static file. The job still runs in B and C.

Exit code 0 only when every selected target is ready and its job came back in every selected phase. Every local
target has a job today, so a pass needs no flag. A future target the run has no job for fails phases B and C;
`--allow-uncovered` lists it under "No job in this run", marks its cells `excused` and names it in the line
"Excused by --allow-uncovered (N): ...".

## What a failure means

A red row stops the release. The only other way out is to name the target in the README as not working on that
ComfyUI version, with the reason from the table. The release then ships with that sentence. Rerun after the fix with
the same `--out`: targets that already passed are kept (`--again` runs them anyway).

## Proving the run itself without an engine

`scripts/release_run_fake_engine.py` is a small fake ComfyUI. It serves a recorded `/object_info` and `/system_stats`
and accepts `/prompt` and `/upload/image`. It finishes jobs with tiny valid PNG, MP4 and FLAC files made by ffmpeg, of
the size and length the graph asks for. Every request is counted (`GET /fake/stats`), and any interrupt, free or queue
write is counted as forbidden.

It writes an H3 take's `.mctx.safetensors` sidecar (header only, `self_id` = the mp4's SHA-256), trims a continuation
take by its held windows, renders each picture at the size the graph's own nodes decide (a picture the product would
reject at another size), and answers the H3 node pack's `/obvpm/h3/delete_take` for staged copies.

Its switches:

- `--megapixels-step 0.1` serves the step that ComfyUI 0.41 and 0.44 answered.
- `--pending N` seeds foreign queued jobs.
- `--drop-model` removes a model file.
- `--job-seconds 15` makes jobs long enough to kill a run while its job is on the engine.

`tests/backend/test_w45_release_run.py` covers the pure parts (selection, cap, queue rule, refusal-cause rule, ledger,
verdict, table, job order, the jobs a selection needs, the engine state after a kill, the summary before sending and
the excused rows) without any network.

## Where readiness comes from

Image targets ask `generation/image_readiness.image_target_readiness`, the product's single readiness function, when
the tree has it. Area-edit targets and the Krea 2 producer ask it too as soon as it knows them (it answers anything but
`unknown_target`); before that, area edits read `no_live_check` and the producer reads the model catalog. A tree
without the function (1.1.1) is asked through the public health route, as the page did then.

Other targets use their public readiness:

- video: `/generation/health`
- voice and music: their target lists
- the Krea 2 producer: the model catalog

The swap point is `READINESS_MODULE` in `scripts/release_run_product.py`.
