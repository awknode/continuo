"""A failed sample rollback must not leave Recent pointing at a removed project."""
from pathlib import Path
from unittest import mock
from tests.backend.test_w21_pkg_sample import env  # noqa: F401
from tests.backend.test_w32_rel_sample_rollback import _failing_plan


def test_registry_write_failure_keeps_the_project_manifest(env):  # noqa: F811
    api, call, tmp = env
    store = api._recent_project_store_factory()
    original = store._write_registry
    def write(entries):
        if not entries:
            raise OSError('injected registry write failure')
        return original(entries)
    with mock.patch.object(store, '_write_registry', side_effect=write), mock.patch.object(api, '_sample_plan', _failing_plan(api, lambda target: None)):
        out = call('continuo_project_sample', parent=str(tmp / 'P'))
    assert not out['ok']
    assert (tmp / 'P' / 'Sample film' / 'project.json').is_file()
    recent = store.list_recent()['projects']
    assert len(recent) == 1 and recent[0]['available'] is True


def test_missing_manifest_is_offline_and_returns_a_specific_code(env):  # noqa: F811
    import asyncio
    api, _call, tmp = env
    store = api._recent_project_store_factory()
    folder = tmp / 'project'
    folder.mkdir()
    project = store.create_project(folder, 'Film')['project']
    (folder / 'project.json').unlink()
    recent = store.list_recent()['projects']
    assert recent[0]['available'] is False
    result = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=project['project_id'])))
    assert result['error']['code'] == 'project_manifest_missing'

