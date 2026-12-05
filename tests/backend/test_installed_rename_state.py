"""Installed backend preserves legacy recents and bridge state authority."""
import hashlib

from fastapi import FastAPI
from fastapi.testclient import TestClient

from tests.backend.test_installed_discovery import installed_tree, load_installed_api


def bytes_inventory(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob('*') if p.is_file() and '__pycache__' not in p.parts}


def test_installed_recent_route_reads_legacy_project_without_mutation(installed_tree, tmp_path, monkeypatch):
    home, _, _, _, _ = installed_tree
    monkeypatch.setenv('HERMES_HOME', str(home))
    api = load_installed_api(home, monkeypatch)
    directory = tmp_path / 'artist-projects/test'
    directory.mkdir(parents=True)
    created = api.studio_core.RecentProjectStore(hermes_home=home).create_project(str(directory), 'test')
    project_id = created['project']['project_id']
    # Model an existing pre-rename profile while preserving project and key bytes.
    current = home / 'plugin-data/film-suite'
    legacy = home / 'plugin-data/flux3-console'
    current.rename(legacy)
    before = bytes_inventory(home / 'plugin-data')
    app = FastAPI()
    app.include_router(api.router, prefix='/api/plugins/film-suite')
    with TestClient(app) as client:
        response = client.get('/api/plugins/film-suite/projects/recent')
    assert response.status_code == 200
    # p5e-frm item 5 (frame decision 10): Recent also answers item_count + cover (an empty project: 0, null).
    assert response.json() == {'projects': [{'project_id': project_id, 'name': 'test', 'available': True, 'item_count': 0, 'cover': None}]}
    assert api._recent_project_store_factory().registry_path == legacy / 'recent-projects.json'
    assert api.state_root(home / 'plugin-data') == legacy
    assert before == bytes_inventory(home / 'plugin-data')
    assert not current.exists()


def test_installed_bridge_factories_keep_legacy_state_files(installed_tree, monkeypatch):
    home, _, _, _, _ = installed_tree
    monkeypatch.setenv('HERMES_HOME', str(home))
    api = load_installed_api(home, monkeypatch)
    window_id = 'win_' + 'a' * 32
    for kind in ['music', 'image']:
        legacy = home / f'plugins/flux3-console/{kind}-bridge'
        states = legacy / 'states'
        states.mkdir(parents=True)
        # An opaque state sentinel proves authority/bytes without generating
        # or acknowledging an action. Production schemas have their own suite.
        (states / f'{window_id}.json').write_bytes(b'{"artist":"unchanged"}')
        before = bytes_inventory(legacy)
        store = getattr(api, f'_{kind}_bridge_store')()
        assert store.root == legacy
        assert store.state_dir == states
        assert store._state_path(window_id).read_bytes() == b'{"artist":"unchanged"}'
        assert bytes_inventory(legacy) == before
        assert not (home / f'plugins/film-suite/{kind}-bridge').exists()
