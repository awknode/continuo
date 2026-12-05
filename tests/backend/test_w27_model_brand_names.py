"""Lane w27-model item 2 (owner default decision, reversible): the published Image builder catalog carries no other
company's name as a key or label. A style key and a LoRA key that named a company were renamed (the LoRA's label
too); the artist's LoRA FILE keeps its name on disk. An old stored key still resolves through ``key_aliases``, and the
exporter writes the same keys. The renamed keys and labels are the artist's (private overlay); this file reads them
from the overlay's ``key_aliases`` and names none of them.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

from tests.backend.helpers import private_builder_catalog_or_skip, private_builder_dir

ROOT = Path(__file__).resolve().parents[2]
BUILDER = ROOT / "backend" / "film-suite" / "dashboard" / "image_builder"
CATALOG = BUILDER / "krea2-builder-catalog.v1.json"


def _catalog() -> dict:
    return json.loads(CATALOG.read_text(encoding="utf-8"))


def _private() -> tuple[dict, Path]:
    return private_builder_catalog_or_skip()


class _Brands:
    """The renamed-away company words: the overlay's old alias keys (the source keeps no list of them)."""
    def search(self, text: str) -> bool:
        words = [old.lower() for table in _private()[0].get("key_aliases", {}).values() for old in table]
        return any(word in str(text).lower() for word in words)


BRANDS = _Brands()


def test_public_catalog_has_no_option_and_no_alias():
    assert _catalog()["options"] == [] and "key_aliases" not in _catalog()


def test_no_brand_name_in_published_keys_labels_or_tiles():
    for option in _private()[0]["options"]:
        for field in ("key", "label", "source_label", "group", "thumb", "axis_label"):
            assert not BRANDS.search(str(option.get(field) or "")), (option["axis"], option["key"], field)


def _renamed() -> list[tuple[str, str, str]]:
    """(axis, old key, new key) for every alias of the overlay catalog."""
    return [(axis, old, new) for axis, table in _private()[0]["key_aliases"].items() for old, new in table.items()]


def test_renamed_options_keep_their_text_file_and_tile():
    catalog, builder = _private()
    by_key = {(o["axis"], o["key"]): o for o in catalog["options"]}
    renamed = _renamed()
    assert {axis for axis, _old, _new in renamed} == {"style", "lora"}
    for axis, old, new in renamed:
        option = by_key[(axis, new)]
        assert BRANDS.search(old) and not BRANDS.search(new) and not BRANDS.search(option["label"]), (axis, new)
        assert option["text"] and option["thumb"] == f"thumbs/{axis}/{new}.jpg" and (builder / option["thumb"]).is_file()
        if axis == "lora":  # the file on disk keeps its name
            assert option["file"].startswith("krea2/") and option["file"].endswith(".safetensors")
            assert isinstance(option["strength"], float)


def test_old_keys_resolve_through_aliases():
    catalog = _private()[0]
    keys = {(o["axis"], o["key"]) for o in catalog["options"]}
    assert len(_renamed()) == 2
    for axis, old, new in _renamed():
        assert (axis, new) in keys and (axis, old) not in keys


# w41-img-a F19: the LoRAs are model-only (LoraLoaderModelOnly), so a trained trigger reaches the model only as text.
# The tiles whose trainer names one carry it; the expected triggers live in the private exporter.
def _exporter():
    import importlib.util
    import pytest
    raw = os.environ.get("CONTINUO_PRIVATE_EXPORTER")
    if not raw or not Path(raw).is_file():
        pytest.skip("needs the private builder exporter: set CONTINUO_PRIVATE_EXPORTER to its file")
    spec = importlib.util.spec_from_file_location("w41_export_krea2_builder", raw)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module, Path(raw).read_text(encoding="utf-8")


def test_exporter_writes_the_same_keys_and_aliases():
    module, _text = _exporter()
    assert module.KEY_ALIASES == _private()[0]["key_aliases"]
    for (axis, old), new in module.KEY_RENAMES.items():
        assert module.KEY_ALIASES[axis][old] == new
    lora_aliases = module.KEY_ALIASES["lora"]
    new_lora_keys = {v[0] for v in module.LORA_KEYS.values() if isinstance(v, tuple)}
    assert set(lora_aliases.values()) <= new_lora_keys
    assert not any(BRANDS.search(v[1]) for v in module.LORA_KEYS.values() if isinstance(v, tuple))


def test_lora_tiles_carry_their_trained_trigger():
    module, _text = _exporter()
    expected = {module.LORA_KEYS[f][0]: t for f, t in module.TRAINED_TRIGGERS.items()}
    assert len(expected) >= 3
    by_key = {o["key"]: o for o in _private()[0]["options"] if o["axis"] == "lora"}
    for key, trigger in expected.items():
        assert by_key[key]["text"] == trigger, key
