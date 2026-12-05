"""F6 identity migration: preserve private authority and all legacy bytes."""
import importlib.util
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[2]

def migration():
    path = ROOT / 'backend/film-suite/dashboard/generation/legacy_plugin_migration.py'
    assert path.is_file(), 'F6 migration module must exist'
    spec = importlib.util.spec_from_file_location('f6_migration_test', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

@pytest.mark.parametrize('relative', ['plugin-data', 'cache', '.', 'plugins'])
def test_existing_legacy_root_keeps_all_work_and_identity(tmp_path, relative):
    mod = migration()
    parent = tmp_path / relative
    old = parent / 'flux3-console'
    old.mkdir(parents=True)
    work = old / 'artist-work.bin'
    work.write_bytes(b'unchanged private identity and work')
    assert mod.state_root(parent) == old
    assert mod.state_root(parent) == old
    assert work.read_bytes() == b'unchanged private identity and work'
    assert not (parent / 'film-suite').exists()

@pytest.mark.parametrize('name', ['flux3-console', 'film-suite'])
def test_state_root_refuses_file_in_place_of_a_directory(tmp_path, name):
    mod = migration()
    (tmp_path / name).write_bytes(b'artist bytes remain')
    with pytest.raises(mod.MigrationConflict):
        mod.state_root(tmp_path)
    assert (tmp_path / name).read_bytes() == b'artist bytes remain'


def test_config_alias_never_changes_shared_unrelated_tokens():
    mod = migration()
    original = b'defaults: &ids [flux3-console]\nplugins:\n  enabled: *ids\n'
    with pytest.raises(mod.MigrationConflict):
        mod.config_bytes(original)


@pytest.mark.parametrize('relative', ['plugin-data', 'cache', '.', 'plugins'])
def test_new_profile_uses_model_neutral_root_without_creating_it(tmp_path, relative):
    mod = migration()
    parent = tmp_path / relative
    assert mod.state_root(parent) == parent / 'film-suite'
    assert not parent.exists() or not list(parent.iterdir())

def test_both_roots_are_never_merged_or_overwritten(tmp_path):
    mod = migration()
    for name in ['film-suite', 'flux3-console']:
        (tmp_path / name).mkdir()
        (tmp_path / name / 'work').write_text(name)
    with pytest.raises(mod.MigrationConflict):
        mod.state_root(tmp_path)
    assert (tmp_path / 'film-suite/work').read_text() == 'film-suite'
    assert (tmp_path / 'flux3-console/work').read_text() == 'flux3-console'

def test_config_enable_tokens_only_byte_preserving(tmp_path):
    mod = migration()
    original = b'\xef\xbb\xbf# flux3-console comment\r\nplugins:\r\n  enabled:\r\n    - flux3-console # keep\r\n    - other\r\n  settings:\r\n    note: flux3-console\r\ndashboard:\r\n  plugins:\r\n    enabled: ["flux3-console", other]\r\nother: flux3-console\r\n'
    expected = original.replace(b'- flux3-console # keep', b'- film-suite # keep').replace(b'["flux3-console", other]', b'["film-suite", other]')
    assert mod.config_bytes(original) == expected
    assert mod.config_bytes(expected) == expected

@pytest.mark.parametrize('prefix', ['flux3-console', 'film-suite'])
def test_project_transaction_residue_remains_recognized(prefix):
    import re
    mod = migration()
    assert hasattr(mod, 'TOMBSTONE_PATTERN'), 'legacy transaction residue needs a compatibility grammar'
    pattern = re.compile(mod.TOMBSTONE_PATTERN)
    assert pattern.fullmatch('.' + prefix + '-tombstone-' + 'a' * 32 + '.bin')
    assert not pattern.fullmatch('.' + prefix + '-tombstone-' + 'a' * 31 + '.bin')
    assert not pattern.fullmatch('foreign-' + prefix + '-tombstone-' + 'a' * 32 + '.bin')

@pytest.mark.parametrize('text', [b'plugins:\n  enabled: []\n', b'plugins:\n  enabled: [film-suite]\n', b'# flux3-console\nother: flux3-console\n'])
def test_config_without_legacy_enable_entry_unchanged(text):
    assert migration().config_bytes(text) == text


@pytest.mark.parametrize('consumer', [
    'prepared', 'analysis', 'image-bridge', 'music-bridge', 'image-edits',
    'step-history', 'profile-paths', 'recents', 'receipt-enrollment',
    'music-global', 'shoot-ledger', 'image-ledger', 'staging',
])
def test_real_default_consumers_keep_legacy_authority_and_bytes(tmp_path, monkeypatch, consumer):
    """Exercise production path producers, not merely the resolver in isolation."""
    import importlib
    from tests.backend.helpers import load_repository_plugin_api
    home = tmp_path / 'profile'
    local = tmp_path / 'localappdata'
    monkeypatch.setenv('HERMES_HOME', str(home))
    monkeypatch.setenv('LOCALAPPDATA', str(local))
    legacy = 'flux3-console'
    data = home / 'plugin-data' / legacy
    profile = home / legacy
    plugins = home / 'plugins' / legacy
    cache = home / 'cache' / legacy
    local_root = local / 'hermes' / legacy
    roots = [data, profile, cache, local_root, plugins / 'image-bridge', plugins / 'music-bridge']
    for path in roots:
        path.mkdir(parents=True)
        (path / 'artist-work.bin').write_bytes(b'old work and absolute authority')
    # Installing new code must not hide legacy plugin-contained bridge state.
    (home / 'plugins' / 'film-suite').mkdir()
    api = load_repository_plugin_api()
    monkeypatch.setattr(api, '_active_hermes_home', lambda: home)
    generation = api.generation.__name__
    studio = api._STUDIO_CORE_PACKAGE_NAME
    def observed():
        if consumer == 'prepared': return api.prepared_cache_dir(), local_root / 'prepared'
        if consumer == 'analysis':
            # This proof exercises only the stdlib cache path, not optional DSP.
            import sys
            from types import ModuleType
            try:
                import numpy  # noqa: F401
            except ImportError:
                monkeypatch.setitem(sys.modules, 'numpy', ModuleType('numpy'))
            path = ROOT / 'backend/film-suite/dashboard/music_analysis.py'
            spec = importlib.util.spec_from_file_location('f6_music_cache_owner_test', path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            return module._cache_dir(), local_root / 'analysis'
        if consumer == 'image-bridge': return api._image_bridge_store().root, plugins / 'image-bridge'
        if consumer == 'music-bridge': return api._music_bridge_store().root, plugins / 'music-bridge'
        if consumer == 'image-edits': return api._edit_store().root, data / 'image-edits'
        if consumer == 'step-history': return api._image_step_store().root, data / 'image-step-history'
        if consumer == 'profile-paths':
            paths = importlib.import_module(studio + '.path_boundary')
            return paths._unprepared_profile_paths(home)[2], data / 'path-identity.key'
        if consumer == 'recents':
            store = api.studio_core.RecentProjectStore(hermes_home=home)
            return store.plugin_data_dir, data
        if consumer == 'receipt-enrollment':
            owner = importlib.import_module(studio + '.image_core.receipt_key_enrollment')
            return owner._paths(home).receipt_dir, profile / 'receipt-key'
        if consumer == 'music-global': return api._music_store_context()[0], profile / 'music'
        if consumer == 'staging':
            publishing = importlib.import_module(generation + '.publishing')
            return publishing.DEFAULT_STAGING_ROOT, cache / 'staging'
        if consumer in {'shoot-ledger', 'image-ledger'}:
            leaf, cls, filename = ('job_store', 'JobStore', 'generation-jobs.sqlite3') if consumer == 'shoot-ledger' else ('image_job_store', 'ImageProducerJobStore', 'image-producer-jobs.sqlite3')
            mod = importlib.import_module(generation + '.' + leaf)
            monkeypatch.setattr(mod, 'get_hermes_home', lambda: home)
            store = getattr(mod, cls)()
            try: return store.path, data / filename
            finally: store.close()
        raise AssertionError(consumer)
    for _ in range(2):
        actual, expected = observed()
        assert actual == expected, consumer
    for path in roots:
        assert (path / 'artist-work.bin').read_bytes() == b'old work and absolute authority'
    assert not (home / 'plugin-data' / 'film-suite').exists()
    assert not (home / 'film-suite').exists()
    assert not (home / 'cache' / 'film-suite').exists()
    assert not (local / 'hermes' / 'film-suite').exists()
