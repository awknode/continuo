"""Lane w26-player (GEM-056, accept128/59): an Image edit job (Fill on Qwen-Image 2.1 Edit) is named like every other
job, "<runs on> · <model>" = "Local · Qwen-Image 2.1 Edit" (the Edit panel's Model field), never its workflow id
qwen-image-2.1-edit-pe-v3. Reference: Resolve's render queue names a job by its preset. Red on c1be1eae."""
from __future__ import annotations

from tests.backend.helpers import load_repository_plugin_api


def test_qwen_edit_job_reads_local_and_its_model_name():
    api = load_repository_plugin_api()
    api.__dict__.pop("_JOB_WORKFLOW_LABELS_CACHE", None)
    assert api._job_workflow_label("qwen-image-2.1-edit-pe-v3") == "Local · Qwen-Image 2.1 Edit"


def test_every_edit_target_is_named_from_its_capability_family():
    api = load_repository_plugin_api()
    api.__dict__.pop("_JOB_WORKFLOW_LABELS_CACHE", None)
    caps = api._edit_contract_module().load_capabilities()
    targets = {op["target_id"] for fam in caps["families"] for op in (fam.get("operations") or {}).values() if isinstance(op, dict) and op.get("target_id")}
    assert targets
    for target_id in targets:
        label = api._job_workflow_label(target_id)
        assert label != target_id and label.startswith("Local · "), (target_id, label)
    # Unchanged: the registry and the model catalog keep naming their own targets.
    assert api._job_workflow_label("krea2-turbo-t2i-create") == "Local · Krea 2"
    assert api._job_workflow_label("some-new-workflow-v9") == "some-new-workflow-v9"
