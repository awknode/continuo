"""Routes package membership is discovered at refresh, enforced at install."""
import importlib.util
import json
from pathlib import Path
import hashlib

import pytest

from tests.backend.helpers import repository_root


def load_script(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), repository_root() / 'scripts' / f'{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_routes(tmp_path):
    directory = tmp_path / 'backend/film-suite/dashboard/routes'
    directory.mkdir(parents=True)
    (directory / '__init__.py').write_text('# routes\n', encoding='utf-8')
    (directory / 'image.py').write_text('# image\n', encoding='utf-8')
    return directory


def test_refresh_includes_new_routes_package_without_manual_baseline_edit(tmp_path):
    directory = make_routes(tmp_path)
    baseline_path = tmp_path / 'baseline.json'
    baseline_path.write_text(json.dumps({'sources': {}, 'workflows': {}, 'packages': {}}), encoding='utf-8')
    checker = load_script('verify-baseline')
    baseline = checker.refresh_baseline(repository_root=tmp_path, baseline_path=baseline_path)
    package = baseline['packages']['routes']
    assert package['repository_directory'] == directory.relative_to(tmp_path).as_posix()
    assert package['files'] == {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(directory.glob('*.py'))
    }
    checker.verify_baseline(repository_root=tmp_path, baseline_path=baseline_path, require_repository_match=True)


def test_installer_refuses_to_omit_routes_from_package_inventory(tmp_path):
    make_routes(tmp_path)
    baseline_path = tmp_path / 'baseline.json'
    baseline_path.write_text(json.dumps({'sources': {}, 'workflows': {}, 'packages': {}}), encoding='utf-8')
    installer = load_script('install-local')
    with pytest.raises(installer.InstallError, match='routes package is missing'):
        installer._check_repository_matches_baseline(tmp_path, baseline_path)


def test_refreshed_routes_pass_installer_membership_and_live_mapping(tmp_path):
    directory = make_routes(tmp_path)
    baseline_path = tmp_path / 'baseline.json'
    checker = load_script('verify-baseline')
    checker.refresh_baseline(repository_root=tmp_path, baseline_path=baseline_path)
    installer = load_script('install-local')
    installer._check_repository_matches_baseline(tmp_path, baseline_path)
    home = tmp_path / 'home'
    assert installer._package_live_root(home, directory, 'routes') == home / 'plugins/film-suite/dashboard/routes'


def make_dashboard_package(tmp_path, name):
    directory = tmp_path / 'backend/film-suite/dashboard' / name
    directory.mkdir(parents=True)
    (directory / '__init__.py').write_text(f'# {name}\n', encoding='utf-8')
    (directory / 'store.py').write_text('# store\n', encoding='utf-8')
    return directory


def test_refresh_discovers_every_dashboard_package(tmp_path):
    # install83 shipped without dashboard/voice and dashboard/control: the plugin failed to import.
    make_routes(tmp_path)
    for name in ('voice', 'control'):
        make_dashboard_package(tmp_path, name)
    (tmp_path / 'backend/film-suite/dashboard/assets').mkdir()  # not a package: no __init__.py
    baseline_path = tmp_path / 'baseline.json'
    baseline_path.write_text(json.dumps({'sources': {}, 'workflows': {}, 'packages': {}}), encoding='utf-8')
    checker = load_script('verify-baseline')
    baseline = checker.refresh_baseline(repository_root=tmp_path, baseline_path=baseline_path)
    assert {'voice', 'control', 'routes'} <= set(baseline['packages'])
    assert 'assets' not in baseline['packages']
    assert set(baseline['packages']['voice']['files']) == {'__init__.py', 'store.py'}
    installer = load_script('install-local')
    installer._check_repository_matches_baseline(tmp_path, baseline_path)


def test_installer_refuses_a_dashboard_package_missing_from_the_baseline(tmp_path):
    make_routes(tmp_path)
    baseline_path = tmp_path / 'baseline.json'
    checker = load_script('verify-baseline')
    checker.refresh_baseline(repository_root=tmp_path, baseline_path=baseline_path)
    make_dashboard_package(tmp_path, 'voice')  # added after the refresh
    installer = load_script('install-local')
    with pytest.raises(installer.InstallError, match='dashboard package voice is missing'):
        installer._check_repository_matches_baseline(tmp_path, baseline_path)
