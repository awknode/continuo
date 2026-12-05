"""A crash after a fresh submit intent must not resurrect an earlier success."""
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize('old_engine', ['old', 'new'], ids=['stale', 'again'])
def test_new_intent_discards_previous_result_on_reopen(tmp_path, monkeypatch, old_engine):
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[2] / 'scripts'))
    import release_run_lib as lib
    path = tmp_path / 'ledger.json'
    binding = {'engine': old_engine, 'comfyui_version': '1', 'commit': 'abc', 'dirty': False, 'tree_hash': None}
    lib.Ledger(path, binding).put('B', 'target', result={'ok': True})
    binding = {**binding, 'engine': 'new'}
    ledger = lib.Ledger(path, binding)
    ledger.put('B', 'target', intent=True, ids={'operation_id': 'new'})
    reopened = lib.Ledger(path, binding)
    assert reopened.get('B', 'target').get('result') is None
    assert reopened.resumable('B', 'target')
    assert not reopened.finished('B', 'target')
    assert lib.verdict([{'target': 'target', 'job': True, 'B': reopened.current('B', 'target')}], 'B')[0] != 0
