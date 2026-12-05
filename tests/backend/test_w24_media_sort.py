"""Lane w24-media: Media's Name sort (Premiere's Icon View "Metadata Sort: Name").

The feed route sorts by the shown name with numbers in number order, pages through it with the same cursor as every
other sort, the agent's media_filter accepts sort "name", and the page's published media state with sort "name" is
valid for the bridge (one refused field would drop the whole window for Hermes).
"""
from __future__ import annotations

import importlib.util
import math

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root


def _items(names):
    return [{"item_id": f"imgjob_{n:032d}", "kind": "image", "label": name, "kept_name": None, "finished_at": 1000.0 + n,
             "_seq": n, "tags": (), "rating": 0, "kept": False}
            for n, name in enumerate(names)]


def _request(api, **kw):
    return api.MediaFeedRequest.model_validate({"schema": "studio.media-feed/1", "owner_scope": "film_owner:scratch", **kw})


def test_feed_sorts_by_name_numbers_in_number_order():
    api = load_repository_plugin_api()
    names = ["shot-10.png", "Shot-2.png", "shot-01.mp4", "shot-01.png", "harbour-pad.mp3", "shot-9.png"]
    view = api._media_view(_items(names), _request(api, sort="name", limit=50))
    got = [i["label"] for i in view["items"]]
    assert got == ["harbour-pad.mp3", "shot-01.mp4", "shot-01.png", "Shot-2.png", "shot-9.png", "shot-10.png"], got


def test_name_sort_cursor_pages_without_gaps_or_repeats():
    api = load_repository_plugin_api()
    names = [f"shot-{n:02d}.{ext}" for n in range(12, 0, -1) for ext in ("png", "mp4")]
    items = _items(names)
    seen, before = [], None
    for _ in range(10):
        body = {"sort": "name", "limit": 5, **({"before": before} if before else {})}
        view = api._media_view(items, _request(api, **body))
        seen += [i["label"] for i in view["items"]]
        before = view.get("next_before")
        if not before:
            break
    assert seen == sorted(names, key=lambda s: (int(s[5:7]), s[8:])), seen
    for item in items:
        assert all(math.isfinite(k) for k in api._media_order_key(item, "name")[:-1])


def _bridge():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"
    spec = importlib.util.spec_from_file_location("w24_media_suite_bridge", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_bridge_accepts_name_sort_for_state_and_filter():
    bridge = _bridge()
    assert bridge.validate_action("media_filter", {"sort": "name"}) == {"sort": "name"}
    media = {"visible": True, "bin": "all", "types": ["image", "video"], "query": "", "sort": "name", "min_rating": 0, "count": 6, "total": 12, "selected": None}
    bridge._validate_media(media)  # raises SuiteBridgeError on a refused field
    with pytest.raises(bridge.SuiteBridgeError):
        bridge.validate_action("media_filter", {"sort": "size"})
