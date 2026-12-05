"""w35-ui-3 (critic run 3 #12): every Jobs row names its workflow in words, never by its versioned id.

The critic's Jobs list showed `yue2-song-v1`, `relayvsr-video-upscale-v1` and `minimax-h3-finish-v1` (and the SA3 /
Foundation-1 rows the same way) where image jobs read "Local · Krea 2". The one shared label map
(_job_workflow_labels, job_names_1.py) read the registry's listed targets and the model catalog only; the registry's
operations on a finished take (H3 Finish, RelayVSR) and the pinned music targets (music_gen/targets.py) were missing,
so the row fell back to the id. The ids stay the rows' target_id (Details).
"""
from __future__ import annotations

import pytest

from tests.backend.helpers import load_repository_plugin_api

WANTED = {
    "yue2-song-v1": "Local · YuE2 Song",
    "sa3-small-music-v1": None,
    "foundation1-loop-v1": None,
    "relayvsr-video-upscale-v1": "Local · RelayVSR · Video upscale",
    "minimax-h3-finish-v1": "Local · MiniMax H3 · Finish",
}


@pytest.mark.parametrize("target_id", sorted(WANTED))
def test_workflow_label_is_words_not_the_id(target_id):
    api = load_repository_plugin_api()
    api.__dict__.pop("_JOB_WORKFLOW_LABELS_CACHE", None)
    label = api._job_workflow_label(target_id)
    assert label and target_id not in label and not label.endswith("-v1"), label
    assert label.startswith("Local · "), label
    if WANTED[target_id]:
        assert label == WANTED[target_id]
