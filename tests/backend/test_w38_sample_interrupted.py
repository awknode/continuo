"""Interrupted sample creation remains visible, unopenable, and safely repairable."""
import asyncio
import json
from unittest import mock

import pytest
from tests.backend.test_w21_pkg_sample import env  # noqa: F401


class Interrupted(BaseException):
    pass


@pytest.mark.parametrize('after_recent', [False, True])
def test_early_kill_is_repaired(env, after_recent):  # noqa: F811
    api, call, tmp = env
    parent = tmp / 'Projects'
    target = parent / 'Sample film'
    store = api._recent_project_store_factory()
    original = store.record_recent

    def interrupt(*args, **kwargs):
        assert (target / 'project.json').exists()
        if after_recent:
            original(*args, **kwargs)
        raise Interrupted()

    with mock.patch.object(store, 'record_recent', side_effect=interrupt), pytest.raises(Interrupted):
        asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    marker = json.loads((target / '.continuo-building').read_text())
    assert marker['sample'] is True and 'project_id' not in marker
    recent = asyncio.run(api.projects_recent())['projects']
    if after_recent:
        assert len(recent) == 1 and recent[0]['state'] == 'incomplete' and not recent[0]['available']
        opened = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=recent[0]['project_id'])))
        assert opened['error']['code'] == 'project_incomplete'
    else:
        assert not recent
    opened = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(target))))
    assert opened['error']['code'] == 'project_incomplete'
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film' and result['sample']['storyboard'] == 6
    assert [p.name for p in parent.iterdir()] == ['Sample film']
    assert not (target / '.continuo-building').exists()


@pytest.mark.parametrize('phase', ['created', 'media'])
def test_interrupted_sample_is_refused_and_repaired(env, phase):  # noqa: F811
    api, call, tmp = env
    parent = tmp / 'Projects'
    if phase == 'created':
        store = api._project_store_factory()
        patch = mock.patch.object(store, 'write_metadata', side_effect=Interrupted())
    else:
        original = api._sample_copy
        def copy_then_die(*args, **kwargs):
            original(*args, **kwargs)
            raise Interrupted()
        patch = mock.patch.object(api, '_sample_copy', side_effect=copy_then_die)
    with patch, pytest.raises(Interrupted):
        asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    # A process kill also discards its Image root and cached project identities.
    if api._IMAGE_FILM_ROOT is not None:
        api._IMAGE_FILM_ROOT.close()
        api._IMAGE_FILM_ROOT = None
        api._IMAGE_FILM_ROOT_PROFILE = None
    target = parent / 'Sample film'
    marker = json.loads((target / '.continuo-building').read_text())
    recent = asyncio.run(api.projects_recent())['projects']
    row = next(p for p in recent if p['project_id'] == marker['project_id'])
    assert row['available'] is False and row['state'] == 'incomplete'
    result = asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=marker['project_id'])))
    assert result['error']['code'] == 'project_incomplete'
    result = asyncio.run(api.projects_open(api.ProjectOpenRequest(directory=str(target))))
    assert result['error']['code'] == 'project_incomplete'
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film'
    assert result['sample']['storyboard'] == 6
    assert not (target / '.continuo-building').exists()
    assert all(p['project_id'] != marker['project_id'] for p in asyncio.run(api.projects_recent())['projects'])


def test_different_marker_id_is_never_repaired(env):  # noqa: F811
    api, call, tmp = env
    parent = tmp / 'Projects'
    parent.mkdir()
    target = parent / 'Sample film'
    target.mkdir()
    created = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(target), name=target.name)))
    project_id = created['project']['project_id']
    marker = target / '.continuo-building'
    marker.write_text(json.dumps({'sample': True, 'project_id': 'prj_' + 'f' * 32, 'started_ns': 1}))
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film 2'
    assert marker.exists() and (target / 'project.json').exists()
    assert any(p['project_id'] == project_id for p in asyncio.run(api.projects_recent())['projects'])
    assert not (parent / 'Sample film 2' / '.continuo-building').exists()


@pytest.mark.parametrize('filename', ['.continuo-building', 'other.txt'])
def test_normal_create_rejects_nonempty_directory(env, filename):  # noqa: F811
    api, call, tmp = env
    target = tmp / 'normal'
    target.mkdir()
    (target / filename).write_text(json.dumps({'sample': True, 'started_ns': 1}))
    result = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(target), name='normal')))
    assert result['error']['code'] == 'project_not_empty'
    assert (target / filename).exists()


@pytest.mark.parametrize('sample,foreign', [(False, False), (True, True)])
def test_repair_preserves_unowned_folder(env, sample, foreign):  # noqa: F811
    api, call, tmp = env
    parent = tmp / 'Projects'
    target = parent / 'Sample film'
    target.mkdir(parents=True)
    marker = target / '.continuo-building'
    marker.write_text(json.dumps({'sample': sample, 'started_ns': 1}))
    if foreign:
        (target / 'artist.txt').write_text('keep')
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film 2'
    assert target.exists()
    if foreign:
        assert (target / 'artist.txt').read_text() == 'keep'
    else:
        assert marker.exists()


def test_early_kill_leftover_in_state_is_repaired_and_name_reused(env):  # noqa: F811
    # w38-fresh3: a kill right after project.json leaves state/.studio-<hex>.tmp; the repair must remove it
    # (nested temp names were not recognised) and the next sample takes the name 'Sample film' again.
    api, call, tmp = env
    parent = tmp / 'Projects'
    target = parent / 'Sample film'
    (target / 'state').mkdir(parents=True)
    (target / '.continuo-building').write_text(json.dumps({'sample': True, 'started_ns': 1}))
    (target / 'state' / ('.studio-' + 'a' * 32 + '.tmp')).write_text('{}')
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film', result
    assert result['sample']['storyboard'] == 6
    assert not (parent / 'Sample film 2').exists()
    assert not (target / '.continuo-building').exists()


def test_leftover_with_foreign_file_keeps_folder_and_marker(env):  # noqa: F811
    api, call, tmp = env
    parent = tmp / 'Projects'
    target = parent / 'Sample film'
    target.mkdir(parents=True)
    (target / '.continuo-building').write_text(json.dumps({'sample': True, 'started_ns': 1}))
    (target / 'my-notes.txt').write_text('artist file')
    result = asyncio.run(api.projects_sample_open(api.ProjectSampleOpenRequest(parent=str(parent))))
    assert result['project']['name'] == 'Sample film 2', result
    assert (target / 'my-notes.txt').read_text() == 'artist file'
    assert (target / '.continuo-building').exists()
