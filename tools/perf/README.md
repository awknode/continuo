# Backend loop-latency perf gate

Starts its own fake ComfyUI (`fake_comfyui.py`) and a uvicorn host for the Film
Suite routes (`harness_app.py`) on free ports, drives load scenarios and measures
a canary request plus event-loop lag. It never touches a running Hermes or ComfyUI.

    <hermes-agent venv python> tools/perf/run_baseline.py --scenarios b,d --duration 60 --seed-jobs 84 --gate-ms 250

Exit 1 when any scenario's canary max or loop-lag max exceeds `--gate-ms`.
`FILM_SUITE_REPO` (default: this checkout) and `HERMES_AGENT_ROOT` select the code
under test. Needs `aiohttp`, `Pillow`, `httpx`, `uvicorn` (all in the Hermes venv);
`py-spy` optional (`--no-pyspy`). Run output goes to `tools/perf/run-*/` (ignored).
