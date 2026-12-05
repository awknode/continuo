"""Lane p6-name item 2d (PRJ-002, VID-060, Project decision 10): a chain take is named by the project rule.

Plan answers the next rule name and reserves nothing; Shoot reserves it (the counter moves); a replayed Shoot keeps it.
"""
from __future__ import annotations

from tests.backend.helpers import repository_root


def test_the_chain_take_name_comes_from_the_project_rule():
    text = (repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "projects" / "chain_1.py").read_text(encoding="utf-8")
    args = text[text.index("def _chain_submit_args("):text.index("def _chain_plan_sync(")]
    assert "f\"{chain['chain_id']}.mp4\"" not in args
    assert '"requested_basename": _chain_take_name(project_ref, manifest, client_request_id, reserve)' in args
    name = text[text.index("def _chain_take_name("):text.index("def _chain_submit_args(")]
    assert "_project_result_name(directory, folder, manifest.get(\"name\"), \"video\", \".mp4\")" in name
    assert "_naming.preview(" in name and "existing.requested_basename" in name
