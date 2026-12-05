import os
import sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import release_run
import release_run_lib as lib


def test_incomplete_walk_cannot_reuse_persisted_proof(tmp_path):
    (tmp_path / 'plugin.yaml').write_text('version: 1.1.2\n')
    sub = tmp_path / 'package'; sub.mkdir()
    code = sub / 'code.py'; code.write_text('one')
    bind = lambda a: {'engine': 'local', 'comfyui_version': '1', **{k: a[k] for k in ('commit', 'dirty', 'tree_hash')}}
    ledger = tmp_path.parent / (tmp_path.name + '-proof.json')
    first = release_run._plugin_identity(tmp_path)
    lib.Ledger(ledger, bind(first)).put('B', 'target', result={'ok': True})
    assert lib.Ledger(ledger, bind(release_run._plugin_identity(tmp_path))).finished('B', 'target')
    original = os.scandir
    def scan(path):
        if Path(path) == sub:
            raise PermissionError('injected denial')
        return original(path)
    code.write_text('two')
    with mock.patch('os.scandir', side_effect=scan):
        unknown = release_run._plugin_identity(tmp_path)
    assert unknown['dirty'] is None and unknown['tree_hash'] is None
    assert not lib.Ledger(ledger, bind(unknown)).finished('B', 'target')
    assert not lib.Ledger(ledger, bind(release_run._plugin_identity(tmp_path))).finished('B', 'target')


def test_root_symlink_is_unknown(tmp_path, monkeypatch):
    import stat
    from types import SimpleNamespace
    original = Path.lstat
    def lstat(path, *args, **kwargs):
        if path == tmp_path:
            return SimpleNamespace(st_mode=stat.S_IFLNK)
        return original(path, *args, **kwargs)
    monkeypatch.setattr(Path, 'lstat', lstat)
    assert release_run._tree_state(tmp_path) == {'dirty': None, 'tree_hash': None}


def test_git_and_cache_are_pruned_and_tree_deterministic(tmp_path):
    (tmp_path / 'plugin.yaml').write_text('version: 1.1.2\n')
    for name in ('.git', '__pycache__'):
        p = tmp_path / name / 'nested'; p.mkdir(parents=True); (p / 'data').write_text('x')
    seen = []
    original = os.scandir
    def scan(path):
        seen.append(Path(path)); return original(path)
    with mock.patch('os.scandir', side_effect=scan):
        first = release_run._tree_state(tmp_path)
    assert first['tree_hash'] and first == release_run._tree_state(tmp_path)
    assert not any(p.name in ('.git', '__pycache__') for p in seen)
