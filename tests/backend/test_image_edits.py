"""Image edits (studio.image-edits/1): develop values + History kept with the owner scope.

Before this lane the pane kept them in plugin localStorage (64 pictures of
develop values, 16 Histories); the 65th edited picture evicted the oldest one,
and nothing reached the project. These cases run the real routes over a real
ProjectStore; on 924321d every case fails because /image/edits/* is missing.
"""
from __future__ import annotations

import asyncio
import json
from unittest import mock

import httpx
import pytest
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

SCHEMA = "studio.image-edits/1"
SHA_A = "a" * 64
SHA_B = "b" * 64


def develop(exposure: float, masks: int = 0) -> dict:
    return {"light": {"exposure": exposure}, "masks": [{"id": f"m{i}", "name": f"Mask {i}", "components": [{"kind": "radial", "c": [0.5, 0.5], "rx": 0.2, "ry": 0.2}], "local": {"exposure": 0.5}} for i in range(masks)]}


def history(sha: str, rows: int = 3, at: int | None = None) -> dict:
    labels = ["Open picture"] + [f"Exposure {i}" for i in range(1, rows)]
    return {"schema": "studio.image-history/1", "sha": sha, "w": 600, "h": 400, "at": rows - 1 if at is None else at,
            "devs": [{}, {"light": {"exposure": 0.5}}], "masks": [], "rows": [[label, "d", min(i, 1), -1] for i, label in enumerate(labels)], "sum": "0123abcd"}


@pytest.fixture
def mounted(tmp_path):
    api = load_repository_plugin_api()
    home = tmp_path / "home"
    home.mkdir()
    projects = api.studio_core.RecentProjectStore(hermes_home=home)
    directory = tmp_path / "project"
    directory.mkdir()
    created = projects.create_project(directory, name="Image edits")
    project_id = created["project"]["project_id"]
    app = FastAPI()
    app.include_router(api.router)

    async def call(path, body):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            response = await client.post(path, json=body)
            return response.status_code, response.json()

    with mock.patch.object(api, "_recent_project_store_factory", return_value=projects), \
            mock.patch.object(api, "_project_store_factory", return_value=projects.project_store), \
            mock.patch.object(api, "_active_hermes_home", return_value=home):
        yield api, home, projects, directory, "film_owner:" + project_id, lambda path, body: asyncio.run(call(path, body))


def read(call, scope, shas=None):
    body = {"schema": SCHEMA, "owner_scope": scope}
    if shas is not None:
        body["sha256s"] = shas
    return call("/image/edits/read", body)


def write(call, scope, sha, revision, dev, hist):
    return call("/image/edits/write", {"schema": SCHEMA, "owner_scope": scope, "sha256": sha, "expected_revision": revision, "develop": dev, "history": hist})


def test_round_trip_keeps_develop_masks_and_history_in_the_project(mounted):
    api, home, projects, directory, scope, call = mounted
    status, empty = read(call, scope, [SHA_A])
    assert status == 200 and empty["pictures"] == {} and empty["missing"] == [SHA_A] and empty["count"] == 0
    dev, hist = develop(0.75, masks=2), history(SHA_A, rows=5, at=3)
    status, saved = write(call, scope, SHA_A, 0, dev, hist)
    assert status == 200 and saved["revision"] == 1, saved
    status, back = read(call, scope, [SHA_A])
    assert status == 200 and back["pictures"][SHA_A]["develop"] == dev and back["pictures"][SHA_A]["history"] == hist
    assert back["pictures"][SHA_A]["revision"] == 1 and back["count"] == 1
    # The document lives in the project folder, one file per picture.
    on_disk = json.loads((directory / "state" / "image-edits" / f"{SHA_A}.json").read_text(encoding="utf-8"))
    assert on_disk["schema"] == SCHEMA and on_disk["scope"] == scope and on_disk["develop"] == dev and on_disk["history"] == hist
    # The project's own shoot state is untouched and still valid.
    assert projects.project_store.read_shoot_state(directory, scope[len("film_owner:"):])["revision"] >= 1
    status, listed = read(call, scope)
    assert status == 200 and listed["index"] == [SHA_A]


def test_conflict_is_409_with_current_revision_and_never_overwrites(mounted):
    api, home, projects, directory, scope, call = mounted
    assert write(call, scope, SHA_A, 0, develop(0.5), None)[0] == 200
    assert write(call, scope, SHA_A, 1, develop(0.6), None)[0] == 200
    status, stale = write(call, scope, SHA_A, 1, develop(9.0), None)
    assert status == 409 and stale["error"]["code"] == "image_edits_conflict" and stale["revision"] == 2
    status, fresh = write(call, scope, SHA_A, 0, develop(9.0), None)
    assert status == 409 and fresh["revision"] == 2
    assert read(call, scope, [SHA_A])[1]["pictures"][SHA_A]["develop"] == develop(0.6)
    # A different picture has its own revision: no conflict across pictures.
    assert write(call, scope, SHA_B, 0, develop(0.1), None)[0] == 200


def test_66_pictures_all_kept_where_the_old_store_kept_64(mounted):
    api, home, projects, directory, scope, call = mounted
    shas = [f"{n:064x}" for n in range(1, 67)]
    for n, sha in enumerate(shas):
        status, result = write(call, scope, sha, 0, develop(round(n / 100, 2), masks=n % 3), history(sha, rows=2 + n % 5))
        assert status == 200, result
    status, listed = read(call, scope)
    assert status == 200 and listed["count"] == 66 and listed["index"] == sorted(shas)
    # Picture A (the first edited) is still exactly there after 65 others.
    status, first = read(call, scope, [shas[0]])
    assert first["pictures"][shas[0]]["develop"] == develop(0.0, masks=0) and first["pictures"][shas[0]]["history"] == history(shas[0], rows=2)
    for chunk in range(0, 66, 16):
        got = read(call, scope, shas[chunk:chunk + 16])[1]
        assert got["missing"] == [] and len(got["pictures"]) == len(shas[chunk:chunk + 16])


def test_bounds_refuse_and_never_evict(mounted):
    api, home, projects, directory, scope, call = mounted
    store = api._image_edits_store
    assert write(call, scope, SHA_A, 0, develop(1.0), None)[0] == 200
    big = develop(0.0)
    big["note"] = "x" * (store.PICTURE_MAX_BYTES + 1)
    status, refused = write(call, scope, SHA_B, 0, big, None)
    assert status == 413 and refused["error"]["code"] == "image_edits_too_large"
    assert read(call, scope)[1]["index"] == [SHA_A]
    # The picture count bound refuses the next new picture; the existing ones stay writable.
    with mock.patch.object(store, "PICTURES_MAX", 2):
        assert write(call, scope, SHA_B, 0, develop(2.0), None)[0] == 200
        status, full = write(call, scope, "c" * 64, 0, develop(3.0), None)
        assert status == 422 and full["error"]["code"] == "image_edits_full" and "nothing was removed" in full["error"]["message"]
        assert write(call, scope, SHA_A, 1, develop(1.5), None)[0] == 200
    with mock.patch.object(store, "SCOPE_MAX_BYTES", 600):
        status, full = write(call, scope, "d" * 64, 0, develop(4.0), None)
        assert status == 422 and full["error"]["code"] == "image_edits_full"
    assert read(call, scope)[1]["index"] == [SHA_A, SHA_B]
    # Malformed input is refused by validation, nothing written.
    assert write(call, scope, "not-a-sha", 0, develop(1.0), None)[0] == 422
    status, bad = write(call, scope, "e" * 64, 0, None, history(SHA_A))
    assert status == 422 and bad["error"]["code"] == "invalid_image_edits"
    assert write(call, scope, "e" * 64, 0, None, {**history("e" * 64), "at": 9})[0] == 422
    assert read(call, scope)[1]["count"] == 2


def test_no_project_and_project_scopes_are_separate(mounted):
    api, home, projects, directory, scope, call = mounted
    scratch = "film_owner:scratch"
    assert write(call, scope, SHA_A, 0, develop(0.5), None)[0] == 200
    assert read(call, scratch, [SHA_A])[1]["missing"] == [SHA_A]
    assert write(call, scratch, SHA_A, 0, develop(-0.5), None)[0] == 200
    assert read(call, scratch, [SHA_A])[1]["pictures"][SHA_A]["develop"] == develop(-0.5)
    assert read(call, scope, [SHA_A])[1]["pictures"][SHA_A]["develop"] == develop(0.5)
    # No project lives in the profile's private plugin data, never in the project.
    private = list(home.rglob(f"{SHA_A}.json"))
    assert len(private) == 1 and "plugin-data" in private[0].parts and "no-project" in private[0].parts
    other_dir = directory.with_name("other")
    other_dir.mkdir()
    other = projects.create_project(other_dir, name="Other")
    other_scope = "film_owner:" + other["project"]["project_id"]
    assert read(call, other_scope, [SHA_A])[1]["missing"] == [SHA_A]


def test_moved_project_keeps_its_edits(mounted):
    api, home, projects, directory, scope, call = mounted
    for n in range(3):
        assert write(call, scope, f"{n + 1:064x}", 0, develop(n / 10), history(f"{n + 1:064x}"))[0] == 200
    moved = directory.with_name("moved-elsewhere")
    directory.rename(moved)
    assert read(call, scope)[0] == 404  # the recent entry still names the old folder
    projects.open_project(moved)
    status, listed = read(call, scope)
    assert status == 200 and listed["count"] == 3
    assert read(call, scope, ["0" * 63 + "2"])[1]["pictures"]["0" * 63 + "2"]["develop"] == develop(0.1)


def test_damaged_file_is_refused_not_used(mounted):
    api, home, projects, directory, scope, call = mounted
    assert write(call, scope, SHA_A, 0, develop(0.5), None)[0] == 200
    target = directory / "state" / "image-edits" / f"{SHA_A}.json"
    target.write_text(target.read_text(encoding="utf-8").replace(SHA_A, SHA_B, 1), encoding="utf-8")
    status, damaged = read(call, scope, [SHA_A])
    assert status == 409 and damaged["error"]["code"] == "image_edits_damaged"
    assert write(call, scope, SHA_A, 1, develop(0.7), None)[0] == 409
    assert str(directory) not in json.dumps(damaged)


def test_agent_tools_read_and_write_with_the_same_validation(mounted):
    api, home, projects, directory, scope, call = mounted
    tools = load_tools()
    rows = {row[0]: row[:3] for row in tools.ROUTE_TOOLS}
    assert rows["continuo_image_edits_read"] == ("continuo_image_edits_read", "POST", "/image/edits/read")
    assert rows["continuo_image_edits_write"] == ("continuo_image_edits_write", "POST", "/image/edits/write")
    handlers = tools.handlers_for(api)
    dev, hist = develop(0.4, masks=1), history(SHA_A)
    wrote = json.loads(asyncio.run(handlers["continuo_image_edits_write"]({"schema": SCHEMA, "owner_scope": scope, "sha256": SHA_A, "expected_revision": 0, "develop": dev, "history": hist})))
    assert wrote["ok"] is True and wrote["data"]["revision"] == 1
    got = json.loads(asyncio.run(handlers["continuo_image_edits_read"]({"schema": SCHEMA, "owner_scope": scope, "sha256s": [SHA_A]})))
    assert got["data"]["pictures"][SHA_A] == read(call, scope, [SHA_A])[1]["pictures"][SHA_A]
    stale = json.loads(asyncio.run(handlers["continuo_image_edits_write"]({"schema": SCHEMA, "owner_scope": scope, "sha256": SHA_A, "expected_revision": 0, "develop": dev, "history": None})))
    assert stale["ok"] is False and stale["http_status"] == 409
    bad = json.loads(asyncio.run(handlers["continuo_image_edits_write"]({"schema": SCHEMA, "owner_scope": scope, "sha256": SHA_B, "expected_revision": 0, "develop": None, "history": hist})))
    assert bad["ok"] is False and bad["http_status"] == 422
