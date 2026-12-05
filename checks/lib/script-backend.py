"""Stand-in script backend for the page-live section ScriptWrite (lane w2-script).

A stdlib HTTP server on 127.0.0.1 that answers the /projects/script/* routes with the REAL
dashboard/script modules (ops.apply, ops.import_state, schema.derive, fountain, fdx, pdf), in
memory, shaped like routes/projects/script_1.py answers them: {saved, revision, ...result,
scene_state?, order?, numbers?}; a *_conflict answers status 409 with {error: {code, message,
retryable, next, details}}. Every saved write records the script.changed payload the route
announces (project_id, revision, by, scenes = ops.touched(result)), read with GET /events.

  python checks/lib/script-backend.py <backend/film-suite> <export dir>   -> prints {"port": N}
  POST /call {url, body}            -> {status, body}
  POST /reset {project_id, fountain?, omit?: [index], synopsis?: {index: text}}  -> {revision, ids}
  GET  /events                      -> [payload] (and clears them)
  POST /py {fn: wrap|bridge_state|bridge_action, ...} -> pages.wrap / suite_bridge.validate_*
"""
from __future__ import annotations

import copy
import json
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, sys.argv[1])
from dashboard.script import fdx, fountain, ops, pages, pdf, schema  # noqa: E402
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("suite_bridge_check", Path(sys.argv[1]) / "dashboard" / "routes" / "shared" / "suite_bridge.py")
suite_bridge = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(suite_bridge)
from dashboard.script.store import ERRORS, error_body  # noqa: E402
from dashboard.script import review as review_rules  # noqa: E402  (lane w14-scr: Hermes' changes under review)

EXPORTS = Path(sys.argv[2])
DOC = {"project_id": "", "revision": 0, "state": None, "kept": {}, "by": "artist", "labels": {}}
EVENTS: list[dict] = []
LABELS = {"/projects/script/scene/add": "scene_add", "/projects/script/scene/write": "scene_write",
          "/projects/script/scene/omit": "scene_omit", "/projects/script/scene/delete": "scene_delete",
          "/projects/script/move": "move", "/projects/script/aside": "aside", "/projects/script/break/add": "break_add",
          "/projects/script/break/rename": "break_rename", "/projects/script/break/remove": "break_remove",
          "/projects/script/card/place": "card_place", "/projects/script/numbers": "numbers_lock",
          "/projects/script/title-page": "title_page", "/projects/script/write": "write_fountain",
          "/projects/script/page-size": "page_size"}  # lane p5b-scr: as routes/projects/script_1.py
LABEL_TEXT = {"scene_add": "add scene", "scene_write": "write scene", "scene_omit": "omit scene", "scene_delete": "delete scene",
              "move": "move", "aside": "aside", "break_add": "add act break", "break_rename": "rename act break",
              "break_remove": "remove act break", "card_place": "place card", "numbers_lock": "scene numbers",
              "title_page": "title page", "write_fountain": "write script"}
LABEL_TEXT = {"scene_add": "add scene", "scene_write": "write scene", "scene_omit": "omit scene", "scene_delete": "delete scene",
              "move": "move", "aside": "aside", "break_add": "add act break", "break_rename": "rename act break",
              "break_remove": "remove act break", "card_place": "place card", "numbers_lock": "scene numbers",
              "title_page": "title page", "write_fountain": "write script"}
ORDER_VERBS = ("scene_add", "move", "aside", "break_add", "break_remove", "numbers_lock", "scene_delete", "write_fountain")


def view(state, which):
    state = state if state is not None else schema.default_state()
    out = {"derived": schema.derive(state, fountain.elements)}
    if which in ("structured", "both"):
        out["state"] = state
    if which in ("fountain", "both"):
        out["fountain"] = fountain.write(state, ids=True)
    return out


def save(state, by, label="", wholesale=False):
    # Lane w14-scr (SCR-071): the review record follows every save exactly as store.change does (review.py rules).
    # Lane w14-fix (S5): wholesale = restore / import / write_fountain, as the routes pass it to store.change.
    DOC["review"] = review_rules.after_save(DOC.get("review") or review_rules.empty(), DOC["kept"].get(DOC["revision"]), state, by, DOC["revision"] + 1, None, ("Hermes: " if by == "hermes" else "") + label, wholesale)
    DOC["revision"] += 1
    DOC["state"] = state
    DOC["by"] = by
    DOC["kept"][DOC["revision"]] = copy.deepcopy(state)
    DOC["labels"][DOC["revision"]] = (("Hermes: " if by == "hermes" else "") + label)[:120]


def args_of(verb, body):
    keys = {"scene_add": ("text", "synopsis", "at", "aside", "shots"), "scene_write": ("scene", "text", "synopsis", "shots"),
            "scene_omit": ("scene", "omitted"), "scene_delete": ("scene", "force"), "move": ("items", "at"),
            "aside": ("scenes", "aside", "at"), "break_add": ("title", "at"), "break_rename": ("break", "title"),
            "break_remove": ("break",), "card_place": ("scene", "x", "y"), "numbers_lock": ("locked",),
            "title_page": ("entries",), "write_fountain": ("fountain",), "page_size": ("size",)}[verb]
    args = {key: body[key] for key in keys if key in body}
    defaults = {"scene_add": {"text": "", "synopsis": "", "at": None, "aside": False}, "scene_omit": {"omitted": True},
                "scene_delete": {"force": False}, "move": {"at": None}, "aside": {"aside": True, "at": None}, "break_add": {"at": None}}
    args = {**defaults.get(verb, {}), **args}
    if verb == "write_fountain":
        args["base"] = DOC["kept"].get(body["expected_revision"])
    return args


def call(url, body):
    expected = body.get("expected_revision", 0)
    by = body.get("by", "artist")
    if url == "/projects/script/read":
        return 200, {"exists": DOC["state"] is not None, "revision": DOC["revision"], "updated_at": None, "label": DOC["labels"].get(DOC["revision"], ""), "by": DOC["by"], **view(DOC["state"], body.get("view", "structured"))}
    if url == "/projects/script/export":
        if DOC["state"] is None:
            raise schema.ScriptError("not_found", "the project has no script yet")
        extra = {}
        if body["format"] == "pdf":
            made = pdf.write(DOC["state"], fountain.elements)
            data, lost, extra = made["data"], {}, {"pages": made["pages"], "title_page": made["title_page"], "size": made["size"]}
        elif body["format"] == "fdx":
            text, lost = fdx.write(DOC["state"])
            data = text.encode("utf-8")
        else:
            data, lost = fountain.write(DOC["state"], ids=False).encode("utf-8"), {}
        name = f"{body.get('name') or 'script'}-r{DOC['revision']}.{body['format']}"
        EXPORTS.mkdir(parents=True, exist_ok=True)
        (EXPORTS / name).write_bytes(data)
        return 200, {"revision": DOC["revision"], "format": body["format"], "file": f"exports/script/{name}", "bytes": len(data), "not_exported": lost, **extra}
    if url == "/projects/script/revisions":
        # Lane w10-script: as store.revisions / read_revision (newest first; label, by).
        if body.get("revision") is None:
            rows = [{"revision": r, "updated_at": None, "label": DOC["labels"].get(r, ""), "by": "hermes" if DOC["labels"].get(r, "").startswith("Hermes: ") else "artist"} for r in sorted(DOC["kept"], reverse=True)]
            return 200, {"revision": DOC["revision"], "revisions": rows}
        if body["revision"] not in DOC["kept"]:
            raise schema.ScriptError("revision_unknown", f"revision {body['revision']} is not kept")
        return 200, {"revision": body["revision"], "updated_at": None, "label": DOC["labels"].get(body["revision"], ""), "by": "artist", **view(DOC["kept"][body["revision"]], body.get("view", "structured"))}
    if url == "/projects/script/restore":
        # Lane w10-script item 3: as routes/projects/script_1.py projects_script_restore.
        if body["revision"] not in DOC["kept"]:
            raise schema.ScriptError("revision_unknown", f"revision {body['revision']} is not kept")
        if expected > DOC["revision"]:
            raise schema.ScriptError("script_conflict", "expected_revision is newer than the script")
        after, _result, changed = ops.apply(DOC["state"], "restore", {"target": DOC["kept"][body["revision"]], "target_revision": body["revision"], "current": DOC["revision"]}, expected_revision=expected, revision=DOC["revision"] + 1, by=by)
        if changed:
            save(after, by, f"back to version {body['revision']}", wholesale=True)
            EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": by, "scenes": []})
        return 200, {"saved": changed, "revision": DOC["revision"], "restored": body["revision"]}
    if url == "/projects/script/revisions":
        # Lane w10-script: as store.revisions / read_revision (newest first; label, by).
        if body.get("revision") is None:
            rows = [{"revision": r, "updated_at": None, "label": DOC["labels"].get(r, ""), "by": "hermes" if DOC["labels"].get(r, "").startswith("Hermes: ") else "artist"} for r in sorted(DOC["kept"], reverse=True)]
            return 200, {"revision": DOC["revision"], "revisions": rows}
        if body["revision"] not in DOC["kept"]:
            raise schema.ScriptError("revision_unknown", f"revision {body['revision']} is not kept")
        return 200, {"revision": body["revision"], "updated_at": None, "label": DOC["labels"].get(body["revision"], ""), "by": "artist", **view(DOC["kept"][body["revision"]], body.get("view", "structured"))}
    if url == "/projects/script/restore":
        # Lane w10-script item 3: as routes/projects/script_1.py projects_script_restore.
        if body["revision"] not in DOC["kept"]:
            raise schema.ScriptError("revision_unknown", f"revision {body['revision']} is not kept")
        if expected > DOC["revision"]:
            raise schema.ScriptError("script_conflict", "expected_revision is newer than the script")
        after, _result, changed = ops.apply(DOC["state"], "restore", {"target": DOC["kept"][body["revision"]], "target_revision": body["revision"], "current": DOC["revision"]}, expected_revision=expected, revision=DOC["revision"] + 1, by=by)
        if changed:
            save(after, by, f"back to version {body['revision']}", wholesale=True)
            EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": by, "scenes": []})
        return 200, {"saved": changed, "revision": DOC["revision"], "restored": body["revision"]}
    if url == "/projects/script/review":
        # Lane w14-scr (SCR-071): as routes/projects/script_1.py projects_script_review (undo, then accept/clear/read).
        out_undo = None
        if body.get("undo"):
            if body.get("expected_revision") is None:
                raise schema.ScriptError("invalid_op", "undo: needs expected_revision")
            if body["expected_revision"] > DOC["revision"]:
                raise schema.ScriptError("script_conflict", "expected_revision is newer than the script")
            # Lane w14-fix (S1): only scenes in the record now, as store.change(undo_scenes=...); the page is the artist.
            review_rules.admit_undo(DOC.get("review") or review_rules.empty(), DOC["state"], [i["scene"] for i in body["undo"]])
            who = body.get("by", "artist")  # w15-scr (SCR-072): Hermes' undo through the page bridge is Hermes'.
            state, changed = DOC["state"], False
            for item in body["undo"]:
                state, _r, did = ops.apply(state, "scene_write", {"scene": item["scene"], "text": item["text"]}, expected_revision=body["expected_revision"], revision=DOC["revision"] + 1, by=who)
                changed = changed or did
            if body["expected_revision"] > DOC["revision"]:
                raise schema.ScriptError("script_conflict", "expected_revision is newer than the script")
            if changed:
                save(state, who, review_rules.UNDO_LABEL + ("s" if len(body["undo"]) > 1 else ""))
                EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": who, "scenes": [i["scene"] for i in body["undo"]]})
            out_undo = {"saved": changed, "undone": [i["scene"] for i in body["undo"]]}
        record = DOC.get("review") or review_rules.empty()
        if body.get("baselines") is not None or body.get("clear"):
            # Lane w14-fix (S2 + S3): as store.review: the decision names the record's hermes_revision.
            review_rules.admit_decision(record, body.get("expected_hermes_revision"), {**review_rules.prune(record, DOC["state"]), "revision": DOC["revision"]})
            # Lane w16-scr (SCR-073): as store.review: a baseline computed before the artist's later save is refused.
            review_rules.admit_base(DOC["state"], body.get("baselines"), body.get("base_revision"), {**review_rules.prune(record, DOC["state"]), "revision": DOC["revision"]})
            record = DOC["review"] = review_rules.apply(record, DOC["state"], body.get("baselines"), bool(body.get("clear")))
            EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": "artist", "scenes": []})
        else:
            record = review_rules.prune(record, DOC["state"])
        return 200, {**record, "revision": DOC["revision"], **(out_undo or {})}
    if url == "/projects/script/import":
        if expected != DOC["revision"]:
            raise schema.ScriptError("script_conflict", "importing replaces the script; read it and pass that revision")
        built, found = ops.import_state((fdx if body["format"] == "fdx" else fountain).parse(body["text"]), DOC["revision"] + 1, by)
        save(built, by, f"import {body['format']}", wholesale=True)
        EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": by, "scenes": []})
        return 200, {"saved": True, "revision": DOC["revision"], "imported": found, "order": built["order"], "numbers": schema.numbers(built), "aside": schema.aside_ids(built)}
    verb = LABELS.get(url)
    if verb is None:
        return 404, {"detail": "Not Found"}
    if expected > DOC["revision"]:
        raise schema.ScriptError("script_conflict", "expected_revision is newer than the script")
    after, result, changed = ops.apply(DOC["state"], verb, args_of(verb, body), expected_revision=expected, revision=DOC["revision"] + 1, by=by)
    if changed:
        save(after, by, LABEL_TEXT.get(verb, verb), wholesale=verb == "write_fountain")
        EVENTS.append({"project_id": DOC["project_id"], "revision": DOC["revision"], "by": by, "scenes": ops.touched(result)})
    answer = {"saved": changed, "revision": DOC["revision"], **result}
    sid = result.get("scene")
    if isinstance(sid, str) and sid in after["scenes"]:
        answer["scene_state"] = ops.public_scene(sid, after["scenes"][sid])
    if verb in ORDER_VERBS:
        answer["order"], answer["numbers"] = after["order"], schema.numbers(after)
    return 200, answer


def reset(body):
    DOC.update({"project_id": body["project_id"], "revision": 0, "state": None, "kept": {}, "by": "artist", "labels": {}, "review": review_rules.empty()})
    EVENTS.clear()
    if body.get("fountain"):
        state, _ = ops.import_state(fountain.parse(body["fountain"]), 1, "artist")
        ids = schema.scene_ids_in_order(state)
        for index, text in (body.get("synopsis") or {}).items():
            state["scenes"][ids[int(index)]]["synopsis"] = text
        for index in body.get("omit") or []:
            state["scenes"][ids[index]]["omitted"] = True
        save(state, "artist", "import fountain")
    return {"revision": DOC["revision"], "ids": schema.scene_ids_in_order(DOC["state"]) if DOC["state"] else []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def answer(self, status, body):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):  # noqa: N802
        if self.path == "/events":
            out = list(EVENTS)
            EVENTS.clear()
            return self.answer(200, out)
        return self.answer(404, {})

    def do_POST(self):  # noqa: N802
        body = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)) or b"{}")
        if self.path == "/reset":
            return self.answer(200, reset(body))
        if self.path == "/py":
            try:
                if body["fn"] == "wrap":
                    return self.answer(200, {"lines": pages.wrap(body["text"], body["cpl"])})
                if body["fn"] == "bridge_state":
                    return self.answer(200, {"ok": True, "state": suite_bridge.validate_state(body["state"])})
                return self.answer(200, {"ok": True, "payload": suite_bridge.validate_action(body["action"], body["payload"])})
            except suite_bridge.SuiteBridgeError as exc:
                return self.answer(200, {"ok": False, "error": str(exc)})
        try:
            status, out = call(body["url"], body.get("body") or {})
        except schema.ScriptError as exc:
            code = exc.code if exc.code in ERRORS else "script_unavailable"
            status, out = (409 if code.endswith("_conflict") or code == "review_stale_base" else 200), {"error": error_body(code, str(exc), getattr(exc, "details", None))}
        return self.answer(200, {"status": status, "body": out})


class Server(ThreadingHTTPServer):
    # socketserver listens with a backlog of 5; on Windows a full backlog refuses the connection (ECONNREFUSED)
    # instead of queueing it, and the page sends its script requests (read, review, events, saves) in bursts.
    request_queue_size = 128


if __name__ == "__main__":
    server = Server(("127.0.0.1", 0), Handler)
    print(json.dumps({"port": server.server_address[1]}), flush=True)
    server.serve_forever()
