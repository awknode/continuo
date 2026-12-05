"""Exercise the installed tree through Hermes' real dashboard discovery."""
import importlib.util
import json
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import add_hermes_agent_to_sys_path, repository_root
from tests.backend.test_routes_package_install import load_script


def load_installed_api(home, monkeypatch):
    """Import the shipped API, never a repo-relative surrogate."""
    import sys
    add_hermes_agent_to_sys_path()
    path = home / 'plugins/film-suite/dashboard/plugin_api.py'
    spec = importlib.util.spec_from_file_location('installed_discovery_film_suite_api', path)
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, module)
    spec.loader.exec_module(module)
    return module



@pytest.fixture
def installed_tree(tmp_path):
    root = repository_root()
    baseline = tmp_path / 'baseline.json'
    baseline.write_bytes((root / 'docs/references/baseline.json').read_bytes())
    checker = load_script('verify-baseline')
    checker.refresh_baseline(repository_root=root, baseline_path=baseline)
    home = tmp_path / 'home'
    installer = load_script('install-local')
    # Git cleanliness is a publication precondition, not the loader under test.
    with mock.patch.object(installer, '_git_dirty', return_value=False):
        result = installer.install_local(repository_root=root, hermes_home=home, baseline_path=baseline)
    return home, baseline, installer, checker, result


def discover(home):
    add_hermes_agent_to_sys_path()
    from hermes_cli import web_server_dashboard as dashboard
    # Only constrain search roots; the scanner, manifest parser and API path
    # validation are the real Hermes code, not a reimplementation.
    with mock.patch.object(dashboard, '_dashboard_plugin_search_dirs', return_value=[(home / 'plugins', 'user')]):
        return dashboard._discover_dashboard_plugins()


def test_fixture_install_is_discovered_by_real_hermes(installed_tree):
    home, _, _, _, _ = installed_tree
    entries = {entry['name']: entry for entry in discover(home)}
    assert 'film-suite' in entries, 'Hermes cannot mount an API without dashboard/manifest.json'
    assert entries['film-suite']['has_api'] is True
    assert entries['film-suite']['_api_file'] == 'plugin_api.py'
    assert Path(entries['film-suite']['_dir']) == home / 'plugins/film-suite/dashboard'


def test_installed_loader_tree_is_complete(installed_tree):
    home, _, _, _, result = installed_tree
    # Agent loader: plugin.yaml + __init__.py. Dashboard: manifest + its API.
    # Standalone Desktop loader (runtime-loader.ts): <id>/plugin.js only;
    # .hermes-package.json is optional metadata for materialized unified halves.
    required = [
        'plugins/film-suite/plugin.yaml',
        'plugins/film-suite/__init__.py',
        'plugins/film-suite/dashboard/manifest.json',
        'plugins/film-suite/dashboard/plugin_api.py',
        'desktop-plugins/film-suite/plugin.js',
    ]
    for relative in required:
        assert (home / relative).is_file(), f'missing loader surface: {relative}'
        assert any(Path(s['destination']) == home / relative for s in result['surfaces'])
    inventory = json.loads((home / 'plugins/film-suite/install-manifest.json').read_text())
    assert 'dashboard_manifest' in inventory['files']


def test_dashboard_manifest_drift_is_refused(installed_tree):
    home, baseline, installer, _, _ = installed_tree
    manifest = home / 'plugins/film-suite/dashboard/manifest.json'
    manifest.write_text('{"name":"foreign","api":"plugin_api.py"}', encoding='utf-8')
    with mock.patch.object(installer, '_git_dirty', return_value=False):
        with pytest.raises(installer.InstallError, match='dashboard_manifest.*drifted'):
            installer.install_local(repository_root=repository_root(), hermes_home=home, baseline_path=baseline)


def test_check_live_covers_missing_dashboard_manifest(installed_tree):
    home, baseline, _, checker, _ = installed_tree
    manifest = home / 'plugins/film-suite/dashboard/manifest.json'
    assert manifest.is_file()
    checker.verify_baseline(repository_root=repository_root(), baseline_path=baseline, hermes_home=home, check_live=True, require_repository_match=True)
    manifest.unlink()
    with pytest.raises(checker.BaselineError, match='live dashboard_manifest is missing'):
        checker.verify_baseline(repository_root=repository_root(), baseline_path=baseline, hermes_home=home, check_live=True, require_repository_match=True)


def test_refresh_adopts_dashboard_manifest_without_manual_inventory_edit(tmp_path):
    manifest = tmp_path / 'backend/film-suite/dashboard/manifest.json'
    manifest.parent.mkdir(parents=True)
    manifest.write_text('{"name":"film-suite","api":"plugin_api.py"}', encoding='utf-8')
    baseline = tmp_path / 'baseline.json'
    checker = load_script('verify-baseline')
    value = checker.refresh_baseline(repository_root=tmp_path, baseline_path=baseline)
    assert value['sources']['dashboard_manifest']['repository_path'] == 'backend/film-suite/dashboard/manifest.json'
    assert value['sources']['dashboard_manifest']['live_path_relative_to_hermes_home'] == 'plugins/film-suite/dashboard/manifest.json'


def test_installer_refuses_baseline_that_omits_dashboard_manifest(tmp_path):
    manifest = tmp_path / 'backend/film-suite/dashboard/manifest.json'
    manifest.parent.mkdir(parents=True)
    manifest.write_text('{}', encoding='utf-8')
    baseline = tmp_path / 'baseline.json'
    baseline.write_text(json.dumps({'sources': {}, 'workflows': {}, 'packages': {}}), encoding='utf-8')
    installer = load_script('install-local')
    with pytest.raises(installer.InstallError, match='dashboard manifest is missing'):
        installer._check_repository_matches_baseline(tmp_path, baseline)


def test_installed_model_sources_answer_models_missing(installed_tree, monkeypatch, tmp_path):
    # GET /models/missing reads workflows/model-sources.json at run time; the file sits beside the workflow
    # directories, so the workflow surface never copied it and the installed route answered 503.
    home, _, _, _, _ = installed_tree
    installed = home / 'plugins/film-suite/dashboard/workflows/model-sources.json'
    assert installed.is_file(), 'install left out workflows/model-sources.json'
    assert installed.read_bytes() == (repository_root() / 'workflows/model-sources.json').read_bytes()
    spec = importlib.util.spec_from_file_location('installed_model_sources_route', home / 'plugins/film-suite/dashboard/routes/generation/model_sources_1.py')
    assert spec is not None
    source = (home / 'plugins/film-suite/dashboard/routes/generation/model_sources_1.py').read_text(encoding='utf-8')
    assert spec.name
    api = load_installed_api(home, monkeypatch)
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    app = FastAPI(); app.include_router(api.router, prefix='/api/plugins/film-suite')
    monkeypatch.setenv('FILM_SUITE_COMFY_MODELS', str(tmp_path / 'no-models'))
    response = TestClient(app).get('/api/plugins/film-suite/models/missing', params={'workflow': 'audio-stems-v1'})
    assert response.status_code == 200, response.text[:300]
    assert response.json()['schema'] == 'studio.models-missing/1'
