import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts'))
import release_run
import release_run_lib


def git(path, *args):
    return subprocess.run(['git', '-C', str(path), *args], check=True, capture_output=True)


def init(path):
    path.mkdir(exist_ok=True)
    git(path, 'init', '-q')
    git(path, '-c', 'user.name=Test', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'init', '--allow-empty')


@pytest.mark.parametrize('mode', ['ignored', 'untracked', 'nested', 'root_ignored'])
def test_actual_plugin_bytes_bind_proof(tmp_path, mode):
    init(tmp_path)
    tree = tmp_path if mode == 'root_ignored' else tmp_path / 'install'
    tree.mkdir(exist_ok=True)
    if mode == 'nested':
        init(tree)
    if mode in ('ignored', 'root_ignored'):
        (tmp_path / '.gitignore').write_text('install/\ncode.py\n')
        git(tmp_path, 'add', '.gitignore')
        git(tmp_path, '-c', 'user.name=Test', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'ignore')
    (tree / 'plugin.yaml').write_text('version: 1.1.2\n')
    (tree / 'code.py').write_text('one')
    first = release_run._plugin_identity(tree)
    bind = lambda x: {'engine': 'local', 'comfyui_version': '1', **{k: x[k] for k in ('commit', 'dirty', 'tree_hash')}}
    proof = tmp_path.parent / (tmp_path.name + '-proof.json')
    release_run_lib.Ledger(proof, bind(first)).put('B', 'target', result={'ok': True})
    assert release_run_lib.Ledger(proof, bind(release_run._plugin_identity(tree))).finished('B', 'target')
    (tree / 'code.py').write_text('two')
    assert not release_run_lib.Ledger(proof, bind(release_run._plugin_identity(tree))).finished('B', 'target')
