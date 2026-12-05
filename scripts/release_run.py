"""The release run (BCK-240): every local model target of Continuo against a live ComfyUI, before every push.

  python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <folder> --phase A
  python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <folder> --phase B,C --max-jobs 64 --dry-run
  python scripts/release_run.py --engine http://127.0.0.1:8188 --tree . --out <folder> --phase B,C --max-jobs 64

Phase A (static, seconds, GETs only): asks the product's own readiness for every target (image, video, audio; local,
never paid or subscription) and names the reason of every target that is not ready, with the engine version.
Phase B: one smallest job per target through the routes the desktop page calls, in a fresh project under ``--out``.
Phase C: the same job through the registered Hermes tool handlers (``agent_tools.py``) in a second fresh project;
every refusal is kept with its full answer, and a refusal that names no cause is its own failure kind.

Shared engine (the artist works in the same ComfyUI): append only (no interrupt, free, delete, clear or reorder);
``/queue`` is read before every submit and the run waits while more than ``--max-pending`` jobs wait; one own job at
a time; the target's model files are checked through the engine first (a missing file skips it with the reason);
``--max-jobs`` caps the jobs of one invocation (default 0: the caller raises it); ``--dry-run`` prints every job and
sends none; the ledger in ``--out`` makes a rerun resume by the same ids, so a killed run never sends a duplicate.

Writes ``<out>/release-run.json`` (engine version, plugin commit, date, one row per target) and ``release-run.md``.
Exit 0 only when every selected target is ready and its job came back in every selected phase.
Developer tool: never shipped in the catalog tree.
"""
from __future__ import annotations

import argparse
import asyncio
import datetime
import importlib
import importlib.util
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # the release-run helper modules beside this file (a script, not a test)

import release_run_jobs as jobs  # noqa: E402
import release_run_lib as lib  # noqa: E402
import release_run_product as product  # noqa: E402


def _engine_get(engine: str, path: str, timeout: float = 30.0) -> Any:
    """A plain GET to the engine without any proxy (the only kind of call the run makes itself)."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(engine.rstrip("/") + path, timeout=timeout) as response:  # noqa: S310 - the caller's engine
        return json.loads(response.read(64 << 20))


def _tree_paths(tree: Path) -> tuple[Path, Path]:
    """plugin_api.py and agent_tools.py of a worktree (backend/film-suite/...) or a built catalog tree (dashboard/...)."""
    for base in (tree / "backend" / "film-suite", tree):
        api, tools = base / "dashboard" / "plugin_api.py", base / "agent_tools.py"
        if api.is_file() and tools.is_file():
            return api, tools
    raise SystemExit(f"no Continuo plugin in {tree} (looked for backend/film-suite/dashboard/plugin_api.py and dashboard/plugin_api.py)")


def _plugin_identity(tree: Path) -> dict[str, Any]:
    commit = None
    try:
        answer = subprocess.run(["git", "-C", str(tree), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=20)
        commit = answer.stdout.strip() or None if answer.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        commit = None
    version = None
    for path in (tree / "backend" / "film-suite" / "plugin.yaml", tree / "plugin.yaml"):
        if path.is_file():
            for line in path.read_text(encoding="utf-8").splitlines():
                if line.startswith("version:"):
                    version = line.split(":", 1)[1].strip().strip("'\"")
            break
    return {"commit": commit, "version": version, **_tree_state(tree)}


def _tree_state(tree: Path) -> dict[str, Any]:
    """w45-s18 item 2: whether the tree differs from its commit, and a hash of that difference (tracked changes and
    untracked files), so a result of an edited tree is never proof for another edit. Unknown when git cannot say."""
    import hashlib
    import stat

    def linked(info: os.stat_result) -> bool:
        # w45-s28 (cr27 High): a Windows junction reports a plain directory mode and os.walk enters it even with
        # followlinks=False; any reparse point (junction, symlink, mount point, cloud placeholder) is a link here.
        reparse = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
        return stat.S_ISLNK(info.st_mode) or bool(getattr(info, "st_file_attributes", 0) & reparse)

    try:
        # w45-s28 (cr28 High): every component of the path as given (not resolved: resolving would erase a junction
        # on the way) and every entry of the tree, on the git paths too; a link anywhere makes the identity unknown.
        given = Path(os.path.abspath(tree))
        for part in (given, *given.parents):
            if linked(part.lstat()):
                return {"dirty": None, "tree_hash": None}
        root_info = given.lstat()
        if not stat.S_ISDIR(root_info.st_mode):
            return {"dirty": None, "tree_hash": None}

        def raise_walk_error(error):
            raise error

        files = []
        for base, dirs, names in os.walk(given, topdown=True, onerror=raise_walk_error, followlinks=False):
            dirs[:] = sorted(d for d in dirs if d not in (".git", "__pycache__"))
            for name in dirs + sorted(n for n in names if n not in (".git", "__pycache__")):
                path = Path(base) / name
                info = path.lstat()
                mode = info.st_mode
                if linked(info):
                    return {"dirty": None, "tree_hash": None}
                if stat.S_ISREG(mode):
                    files.append(path)
                elif not stat.S_ISDIR(mode):
                    return {"dirty": None, "tree_hash": None}
        tree = given
        git = lambda *a: subprocess.run(["git", "-C", str(tree), *a], capture_output=True, timeout=60)  # noqa: E731
        status = git("status", "--porcelain", "--untracked-files=all")
        root = git("rev-parse", "--show-toplevel") if status.returncode == 0 else None
        others = git("ls-files", "--others", "--exclude-standard", "-z") if root and root.returncode == 0 else None
        ignored = git("ls-files", "--others", "--ignored", "--exclude-standard", "-z") if others and others.returncode == 0 else None
        if status.returncode == 0 and (not root or root.returncode or not root.stdout.strip() or not others or others.returncode or not ignored or ignored.returncode):
            return {"dirty": None, "tree_hash": None}
        if (status.returncode != 0 or Path(root.stdout.decode("utf-8").strip()).resolve() != tree.resolve()
                or bool(others.stdout) or bool(ignored.stdout)):
            if status.returncode and b"not a git repository" not in status.stderr.lower():
                return {"dirty": None, "tree_hash": None}
            # A catalog install has no git metadata. Hash the entire tree, framing
            # each path and content to avoid ambiguous concatenations.
            digest = hashlib.sha256()
            for path in sorted(files, key=lambda p: p.relative_to(tree).as_posix()):
                name = path.relative_to(tree).as_posix().encode("utf-8")
                size = path.stat().st_size
                digest.update(len(name).to_bytes(8, "big") + name + size.to_bytes(8, "big"))
                with path.open("rb") as stream:
                    while chunk := stream.read(1024 * 1024):
                        digest.update(chunk)
            return {"commit": "non-git-content", "dirty": True, "tree_hash": digest.hexdigest()}
        if not status.stdout.strip():
            return {"dirty": False, "tree_hash": None}
        diff = git("diff", "HEAD", "--binary")
        untracked = git("ls-files", "--others", "--exclude-standard", "-z")
        if diff.returncode != 0 or untracked.returncode != 0:
            return {"dirty": None, "tree_hash": None}
        digest = hashlib.sha256(diff.stdout)
        for name in sorted(untracked.stdout.split(b"\0")):
            if name:
                digest.update(b"\0" + name + b"\0")
                path = tree / name.decode("utf-8", "replace")
                if path.is_symlink() or not path.is_file():
                    return {"dirty": None, "tree_hash": None}
                digest.update(path.read_bytes())
        return {"dirty": True, "tree_hash": digest.hexdigest()}
    except (OSError, subprocess.SubprocessError, UnicodeError):
        return {"dirty": None, "tree_hash": None}


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


class _ToolCtx:
    """The part of Hermes' PluginContext ``register_route_tools`` uses: it records each registered handler."""

    def __init__(self):
        self.tools: dict[str, Any] = {}

    def register_tool(self, *, name, handler, **_kwargs):
        self.tools[name] = handler


def _agent_root(root: Path) -> None:
    if str(root) not in sys.path:
        sys.path.append(str(root))


def _own_records(api_path: Path, out: Path) -> str:
    """The product's records base as the product itself answers it (dashboard/local_data), which must lie under
    ``out``: a run that would write into the machine's own records stops before its first route call."""
    module = _load("film_suite_release_run_local_data", api_path.parent / "local_data" / "__init__.py")
    base = module.records_base()
    for name, value in (("records", base), ("engines", module.engines_base())):
        if not lib.inside(value, out):
            raise SystemExit(f"the product's {name} base {value} is not under --out {out}")
    return base


async def _catalogs(page: product.Transport) -> dict[str, Any]:
    out = {}
    for key, tool, args in (("models", "continuo_models_catalog", {}), ("generation", "continuo_targets_catalog", {}),
                            ("voice", "continuo_voice_targets", {}), ("music", "continuo_music_gen_targets", {}),
                            ("edit_caps", "continuo_image_edit_capabilities", {})):
        ok, status, data = await page.step(tool, args)
        if not ok or not isinstance(data, dict):  # w45-s18 item 1: an unread catalog is a failed run, never "{}"
            raise lib.InventoryError(f"catalog {tool} could not be read (HTTP {status}, "
                                     f"{'not an object' if ok else 'refused'}): the run cannot know its targets")
        out[key] = data
    return out


def _gate_factory(args, engine: str, cap: lib.JobCap, ledger: lib.Ledger, phase: str, target_id: str, ids: dict, log,
                  resumed: bool = False):
    async def gate() -> None:
        if args.dry_run:
            raise product.Refused("dry_run", {"reason": "dry run: nothing sent"}, 0)
        if resumed:  # the same ids again: the product answers the job it already has; no cap is spent, the queue is read
            pass
        elif not cap.take():
            raise _Capped(f"the job cap of {cap.limit} for this run is used up (--max-jobs)")
        waited = 0.0
        end = time.monotonic() + args.queue_wait
        while True:
            try:
                queue = await asyncio.to_thread(_engine_get, engine, "/queue")
            except Exception:  # noqa: BLE001 - an unreadable queue means wait
                queue = None
            ok, why = lib.may_submit(queue, args.max_pending)
            if ok:
                break
            if time.monotonic() > end:
                raise TimeoutError(f"the engine queue stayed busy for {args.queue_wait:g} s ({why})")
            if waited == 0.0:
                log(f"  {target_id}: waiting, {why}")
            await asyncio.sleep(args.queue_poll)
            waited += args.queue_poll
        ledger.put(phase, target_id, intent=True, ids=ids, waited_seconds=round(waited, 1),
                   submitted_at=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"))
    return gate


def _guard_product_free(api, allow: bool, log) -> list[str]:
    """The P-H3-Image submit frees the engine's memory when its queue is empty (w28 IMG-220, routes/image/workflow_1.py:
    free_first -> timeline_export.rife_comfy.free_when_idle -> POST /free). On a shared engine the run never frees: the
    call is replaced in this process by a recorder (each call is a fact in the result), unless --allow-product-free."""
    calls: list[str] = []
    if allow:
        return calls
    try:
        api._timeline_export_package()
        rife = importlib.import_module(api._TIMELINE_EXPORT_PACKAGE_NAME + ".rife_comfy")
    except Exception as exc:  # noqa: BLE001 - a tree without it has nothing to guard
        log(f"product free guard: not installed ({type(exc).__name__})")
        return calls

    def recorded(*_args, **_kwargs):
        calls.append(datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"))
        return None
    rife.free_when_idle = recorded
    return calls


class _Capped(Exception):
    pass


async def _project(transport: product.Transport, ledger: lib.Ledger, phase: str, out: Path) -> tuple[dict, Path]:
    """A fresh throwaway project for the phase under ``--out`` (kept in the ledger so a rerun reuses it)."""
    row = ledger.get(phase, "_project")
    directory = out / "projects" / f"phase-{phase}"
    if row and row.get("project"):
        # A rerun is a new process: open the run's own project again, as the page does with Open.
        ok, status, data = await transport.step("continuo_project_open", {"directory": str(directory)})
        if not ok:
            raise SystemExit(f"phase {phase}: the run's project could not be opened again: {json.dumps(data)[:400]}")
        return row["project"], directory
    directory.mkdir(parents=True, exist_ok=True)
    tool = "continuo_project_create"
    ok, status, data = await transport.step(tool, {"directory": str(directory), "name": f"Release run {phase}"})
    if not ok or not isinstance(data.get("project"), dict):
        raise SystemExit(f"phase {phase}: the project could not be created: {json.dumps(data)[:400]}")
    ledger.put(phase, "_project", project=data["project"])
    return data["project"], directory


async def run(args) -> int:
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    phases = lib.parse_phases(args.phase)
    engine = args.engine.rstrip("/")
    log = (lambda text: print(text, flush=True))
    try:
        stats = await asyncio.to_thread(_engine_get, engine, "/system_stats")
        engine_version = (stats.get("system") or {}).get("comfyui_version")
    except Exception as exc:  # noqa: BLE001
        log(f"engine {engine} does not answer GET /system_stats: {type(exc).__name__}")
        return 2
    # w45-s28 (cr28 High): absolute, not resolved, so a junction on the given path still reaches the identity check.
    tree = Path(os.path.abspath(args.tree))
    api_path, tools_path = _tree_paths(tree)
    # The agent code is found from the environment the run was started with; then the product runs on a throwaway
    # Hermes home and its own records base under --out (never the live profile, never the machine's own records,
    # w45-s8) and on the given engine only.
    agent = lib.agent_root(os.environ, Path.home())
    for key, value in lib.own_environment(out).items():
        Path(value).mkdir(parents=True, exist_ok=True)
        os.environ[key] = value
    os.environ["FILM_SUITE_COMFY_URL"] = engine
    for key in ("HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        os.environ.pop(key, None)
    _agent_root(agent)
    log(f"records under {_own_records(api_path, out)}; agent code {agent}")
    api = _load("film_suite_release_run_api", api_path)
    tools = _load("film_suite_release_run_agent_tools", tools_path)
    product.SUBMIT_UNREADY = bool(args.submit_unready)
    frees = _guard_product_free(api, args.allow_product_free, log)
    product.API = api
    try:  # the producer's own default render spec (the page builds the same from the builder catalog)
        product.DEFAULT_RENDER_SPEC = api._image_contract_module().default_render_spec(product.SEED, 512, 512)
    except Exception:  # noqa: BLE001 - the producer job then reports the refusal it gets
        product.DEFAULT_RENDER_SPEC = None
    ctx = _ToolCtx()
    tools.register_route_tools(ctx)
    routes = {name: (method, path) for name, method, path, _d in tools.ROUTE_TOOLS}

    import httpx
    from fastapi import FastAPI
    inner = FastAPI()
    inner.include_router(api.router)
    crashes: list[str] = []

    async def app(scope, receive, send):  # a crashed route answers 500 (as to the page) and its traceback is kept
        try:
            await inner(scope, receive, send)
        except Exception:  # noqa: BLE001
            import traceback
            crashes.append(traceback.format_exc()[-3000:])
            raise
    product.CRASHES = crashes
    plugin = _plugin_identity(tree)
    binding = {"engine": engine, "comfyui_version": engine_version, "commit": plugin.get("commit"),
               "dirty": plugin.get("dirty"), "tree_hash": plugin.get("tree_hash")}
    ledger = lib.Ledger(out / "release-run-ledger.json", binding=binding)
    cap = lib.JobCap(args.max_jobs)
    # raise_app_exceptions=False: a route that crashes answers HTTP 500 to the page; the run records it, as for a user.
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url="http://127.0.0.1",
                                 timeout=600, trust_env=False) as client:
        page = product.PageTransport(client, routes)
        agent = product.AgentTransport(ctx.tools)
        try:
            catalogs = await _catalogs(page)
            pool = product.discover(api, tree, catalogs)
        except (lib.InventoryError, KeyError, TypeError, AttributeError) as exc:
            log(f"FAIL: the target inventory could not be built: {exc}")
            return 1
        missing = lib.inventory_failures(pool)
        if missing:  # w45-s18 item 1: a wired target family absent from discovery fails the run before any job
            for line in missing:
                log(f"FAIL: {line}")
            return 1
        targets = lib.select(pool, args.only, args.kind)
        if any(p in phases for p in ("B", "C")):
            targets, added = lib.with_needs(pool, targets)
            for line in added:
                log(f"selected too: {line}")
        targets = lib.order(targets)
        log(f"engine {engine} ComfyUI {engine_version}; plugin {_plugin_identity(tree)}; {len(targets)} targets; phases {''.join(phases)}")
        if "A" in phases:
            for target in targets:
                cell = await product.readiness(page, target, catalogs)
                cell = {k: v for k, v in cell.items() if k != "answer"} | {"answer": product._clip(cell.get("answer"), 1500),
                                                                         "engine_version": engine_version}
                ledger.put("A", target.id, result=cell)
                log(f"A {target.id:34s} {'ready' if cell['ok'] else cell['kind'] + ': ' + str(cell.get('reason'))[:160]}")
        for phase, transport in (("B", page), ("C", agent)):
            if phase not in phases:
                continue
            if args.dry_run:
                for target in targets:
                    if target.job:
                        log(f"DRY {phase} {target.id}: would send {json.dumps(product.plan(target))}")
                    else:
                        log(f"DRY {phase} {target.id}: no job ({target.no_job})")
                continue
            engine_read = (lambda path: asyncio.to_thread(_engine_get, engine, path))
            project, directory = await _project(transport, ledger, phase, out)
            if phase == "C":
                ledger.put("C", "_newcomer", result={k: product._clip(v, 2000) for k, v in (await _catalogs(agent)).items()})
            for target in targets:
                if not target.job:
                    continue
                if ledger.finished(phase, target.id) and not args.again:
                    log(f"{phase} {target.id}: done earlier, kept")
                    continue
                stored = ledger.current(phase, target.id) or {}
                if stored.get("kind") == lib.STALE:
                    log(f"{phase} {target.id}: {stored['reason'][:200]}")
                if stored.get("kind") == lib.INTERRUPTED:
                    # Music or voice of a stopped run: never sent again on its own while the first job may still be on
                    # the engine; with --retry-interrupted it is sent again once the engine shows it gone or finished.
                    ids_before = (ledger.get(phase, target.id) or {}).get("ids") or {}
                    state = await jobs.engine_state(engine_read, list(ids_before.get("engine_prompt_ids") or []))
                    if not (args.retry_interrupted and lib.may_send_again(state)):
                        cell = {**stored, "engine": state, "reason": "the take queue lived in the stopped run; "
                                + lib.engine_state_sentence(state) + ("" if args.retry_interrupted else "; not sent again "
                                "without --retry-interrupted")}
                        ledger.put(phase, target.id, result=cell)
                        log(f"{phase} {target.id}: {lib.INTERRUPTED}, {cell['reason'][:220]}")
                        continue
                    log(f"{phase} {target.id}: sent again (--retry-interrupted; {lib.engine_state_sentence(state)})")
                    ledger.put(phase, target.id, intent=False, result=None, interrupted_before={"ids": ids_before, "engine": state})
                ready = await product.readiness(page, target, catalogs)
                # no_live_check: the product cannot say before the job (a static file); the job itself is the proof.
                if not ready["ok"] and ready.get("kind") != lib.NO_LIVE_CHECK and not args.submit_unready:
                    cell = {"ok": False, "kind": lib.SKIPPED, "reason": f"not ready on the engine: {ready.get('reason')}"}
                    ledger.put(phase, target.id, result=cell)
                    log(f"{phase} {target.id}: skipped, {cell['reason'][:160]}")
                    continue
                row = ledger.get(phase, target.id) or {}
                ids = row.get("ids") if ledger.resumable(phase, target.id) else None
                resumed = bool(ids)
                if ids:
                    log(f"{phase} {target.id}: resuming {ids.get('product_job_id') or ids.get('operation_id')} (same ids, no new job)")
                else:
                    ids = product.new_ids(target)
                earlier = {t.id: ledger.current(phase, t.id) for t in targets}
                job_ctx = product.Context(transport, project, directory, ids,
                                          _gate_factory(args, engine, cap, ledger, phase, target.id, ids, log, resumed),
                                          args.job_timeout, args.ffprobe, earlier=earlier, engine_get=engine_read, phase=phase,
                                          note=(lambda phase=phase, tid=target.id, ids=ids: ledger.put(phase, tid, ids=ids)))
                job_ctx.resumed = resumed
                try:
                    cell = await product.run_job(job_ctx, target)
                    if cell.get("kind") == lib.INTERRUPTED and args.retry_interrupted and lib.may_send_again(cell.get("engine") or {}):
                        # --retry-interrupted: the engine shows the first job gone or finished; send it again, once.
                        log(f"{phase} {target.id}: sent again (--retry-interrupted; {lib.engine_state_sentence(cell['engine'])})")
                        ledger.put(phase, target.id, interrupted_before={"ids": dict(ids), "engine": cell["engine"]})
                        ids = product.new_ids(target)
                        job_ctx = product.Context(transport, project, directory, ids,
                                                  _gate_factory(args, engine, cap, ledger, phase, target.id, ids, log, False),
                                                  args.job_timeout, args.ffprobe, earlier=earlier, engine_get=engine_read, phase=phase,
                                                  note=(lambda phase=phase, tid=target.id, ids=ids: ledger.put(phase, tid, ids=ids)))
                        cell = await product.run_job(job_ctx, target)
                except _Capped as exc:
                    cell = {"ok": False, "kind": lib.CAPPED, "reason": str(exc)}
                cell["trail"] = job_ctx.trail
                cell["ids"] = ids
                ledger.put(phase, target.id, result=cell, ids=ids)
                log(f"{phase} {target.id}: {cell['kind']} {round(cell.get('seconds') or 0, 1)} s {str(cell.get('reason') or '')[:200]}")
    rows = []
    excusing = args.allow_uncovered and any(p in phases for p in ("B", "C"))
    for target in targets:
        row = {"target": target.id, "kind": target.kind, "surface": target.surface, "job": target.job, "no_job": target.no_job,
               "excused": bool(excusing and not target.job)}
        for phase in phases:
            stored = ledger.current(phase, target.id)  # w45-s18 item 2: another engine's or tree's result is stale
            if stored:
                row[phase] = stored
        rows.append(row)
    code, failures = lib.verdict(rows, [p for p in phases if not (args.dry_run and p != "A")], args.allow_uncovered)
    uncovered = [f"{r['target']}: {r['no_job']}" for r in rows if not r["job"]]
    excused = lib.excused(rows, phases, args.allow_uncovered)
    plans = {t.id: product.plan(t) for t in targets if t.job}
    sending = lib.summary(targets, phases, plans)
    if args.dry_run:
        code = code if "A" in phases else 0
    doc = {"schema": lib.SCHEMA, "date": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
           "engine": {"address": engine, "comfyui_version": engine_version, "system": stats.get("system")},
           "plugin": _plugin_identity(tree), "phases": list(phases), "dry_run": bool(args.dry_run), "max_jobs": args.max_jobs,
           "jobs_sent": cap.used, "product_free_calls_withheld": frees, "exit_code": code, "failures": failures,
           "excused_by_allow_uncovered": excused, "would_send" if args.dry_run else "planned": sending, "rows": rows,
           "agent_newcomer_catalogs": (ledger.get("C", "_newcomer") or {}).get("result") if "C" in phases else None}
    (out / "release-run.json").write_text(json.dumps(doc, indent=1, default=str), encoding="utf-8")
    markdown = (f"# Release run {doc['date']}\n\nEngine ComfyUI {engine_version} at {engine}; plugin "
                f"{doc['plugin'].get('version')} ({(doc['plugin'].get('commit') or 'unknown')[:12]}); phases {''.join(phases)}"
                f"{' (dry run)' if args.dry_run else ''}; jobs sent {cap.used}.\n\n" + lib.table(rows, phases, engine_version)
                + ("\nVerdict: PASS\n" if code == 0 else "\nVerdict: FAIL\n" + "".join(f"- {f}\n" for f in failures))
                + ("\nNo job in this run (not proven by it):\n" + "".join(f"- {u}\n" for u in uncovered) if uncovered else "")
                + (f"\nExcused by --allow-uncovered ({len(excused)}): {', '.join(excused)}\n" if excused else "")
                + ("\n" + "\n".join(lib.summary_lines(sending)) + "\n" if sending["phases"] else ""))
    (out / "release-run.md").write_text(markdown, encoding="utf-8")
    log(markdown)
    return code


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--engine", required=True, help="ComfyUI address, e.g. http://127.0.0.1:8188")
    parser.add_argument("--tree", default=str(HERE.parent), help="a worktree or a built catalog tree")
    parser.add_argument("--out", required=True, help="result folder (ledger, throwaway projects, JSON, Markdown)")
    parser.add_argument("--phase", default=None, help="A, B, C or a list (default all)")
    parser.add_argument("--only", default=None, help="comma list of target ids")
    parser.add_argument("--kind", default=None, help="image, video, audio (comma list)")
    parser.add_argument("--max-jobs", type=int, default=0, help="hard cap on jobs sent by this invocation (default 0)")
    parser.add_argument("--max-pending", type=int, default=lib.MAX_PENDING_DEFAULT)
    parser.add_argument("--queue-wait", type=float, default=3600.0, help="seconds to wait for a busy queue before giving up")
    parser.add_argument("--queue-poll", type=float, default=10.0)
    parser.add_argument("--job-timeout", type=float, default=1800.0)
    parser.add_argument("--ffprobe", default=os.environ.get("FFPROBE") or "ffprobe")
    parser.add_argument("--dry-run", action="store_true", help="print every job it would send; send none")
    parser.add_argument("--again", action="store_true", help="run targets again that passed in an earlier invocation")
    parser.add_argument("--allow-product-free", action="store_true",
                        help="let the product free the engine's memory as it does for P-H3-Image (default: withheld, recorded)")
    parser.add_argument("--submit-unready", action="store_true",
                        help="send the job of a target that is not ready too, to record the refusal a user gets at submit")
    parser.add_argument("--allow-uncovered", action="store_true",
                        help="targets the run has no job for are listed (as excused) but do not fail the verdict")
    parser.add_argument("--retry-interrupted", action="store_true",
                        help="send a music or voice job of a stopped run again once the engine shows its first job gone or finished")
    args = parser.parse_args(argv)
    try:
        lib.parse_phases(args.phase)
    except ValueError as exc:
        parser.error(str(exc))
    return asyncio.run(run(args))


if __name__ == "__main__":
    raise SystemExit(main())
