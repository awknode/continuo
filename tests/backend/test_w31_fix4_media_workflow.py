"""w31-fix4 item 1 (P1 MED-100): /media/feed names a catalog workflow picture's model and what it was made with.

A picture from a catalog workflow (render spec ``studio.image-workflow-settings/1``: P-H3-Image, Ideogram 4, Qwen-Image)
read "Krea 2 Turbo" with undefined Steps/CFG in Media, because the page only knew Krea's fields. The feed item now carries
``model_label`` (the Jobs row's words, ``_image_job_model_label``), ``reference_count`` and ``loras``; a Krea picture keeps
its exact item (no new keys).
"""
from __future__ import annotations

from tests.backend.helpers import load_repository_plugin_api

API = load_repository_plugin_api()


def _job(operation, target, workflow=None):
    snapshot = {"operation": operation, "target_id": target, "artist_input": {"prompt": "p", "seed": 1, "width": 1024, "height": 1024},
                "effective_input": {"workflow": workflow} if workflow is not None else {"render_spec": {"profile": "turbo"}}}
    return {"provider": {"target_id": target}, "request_snapshot": snapshot}, snapshot


def test_a_workflow_picture_names_its_model_references_and_loras():
    workflow = {"target_id": "p-h3-image-lora-edit-v1", "controls": {"seed": 4711, "steps": 12}, "references": [{"image": "a", "role": "image"}, {"image": "b", "role": "image"}],
                "loras": [{"file": "style/harbour.safetensors", "strength": 0.8}]}
    job, snapshot = _job("workflow_edit", "p-h3-image-lora-edit-v1", workflow)
    extras = API._media_workflow_extras(job, snapshot)
    assert extras["model_label"] and "p-h3" not in extras["model_label"] and "Krea" not in extras["model_label"], extras
    assert extras["reference_count"] == 2 and extras["loras"] == [{"file": "style/harbour.safetensors", "strength": 0.8}], extras


def test_a_krea_picture_keeps_its_exact_item():
    job, snapshot = _job("create", "krea2-turbo-t2i-create")
    assert API._media_workflow_extras(job, snapshot) == {}


def test_the_feed_item_carries_them():
    from tests.backend.helpers import repository_root
    text = (repository_root() / "backend/film-suite/dashboard/routes/media/feed_1.py").read_text(encoding="utf-8")
    assert "**_media_workflow_extras(job, snapshot)" in text
