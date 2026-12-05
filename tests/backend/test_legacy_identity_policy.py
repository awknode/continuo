"""Legacy-id policy checks have positive, mutation and stale-allowance controls."""
import hashlib
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

def scanner():
    path = ROOT / 'scripts/check-legacy-identity.py'
    assert path.is_file(), 'F6 legacy identity gate must exist'
    spec = importlib.util.spec_from_file_location('f6_identity_gate', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def test_policy_rejects_new_mention_in_other_file_and_in_allowed_file(tmp_path):
    gate = scanner()
    legacy = '# legacy flux3-console migration'
    (tmp_path / 'migration.py').write_text(legacy + '\n')
    allow = {'migration.py': [hashlib.sha256(legacy.encode()).hexdigest()]}
    assert gate.check_files(tmp_path, ['migration.py'], allow) == []
    (tmp_path / 'new.py').write_text('id = "flux3-console"\n')
    assert gate.check_files(tmp_path, ['migration.py', 'new.py'], allow)
    (tmp_path / 'migration.py').write_text(legacy + '\nid = "flux3-console"\n')
    assert gate.check_files(tmp_path, ['migration.py'], allow)

def test_policy_rejects_stale_allowance(tmp_path):
    gate = scanner()
    (tmp_path / 'migration.py').write_text('# neutral\n')
    assert gate.check_files(tmp_path, ['migration.py'], {'migration.py': ['0' * 64]})

def test_repository_has_no_uninventoried_legacy_ids():
    gate = scanner()
    assert gate.check_repository(ROOT) == []
