"""The model catalog hands sys.path back unchanged after asking Hermes about the subscription provider.

Asking Hermes imports its image providers, and gateway/platforms/base.py prepends the Hermes root to sys.path
on import. Inside the running gateway that reorders every later import. Once it made spawned test children
resolve Hermes' own ``tests`` package. The catalog is a read, so it must not move sys.path.
"""
from __future__ import annotations

import importlib
import importlib.util
import sys

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "film_suite_generation_path_guard"


def _model_catalog():
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(_PACKAGE_NAME, generation_dir / "__init__.py",
                                                  submodule_search_locations=[str(generation_dir)])
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return importlib.import_module(f"{_PACKAGE_NAME}.model_catalog")


def test_subscription_state_leaves_sys_path_unchanged(monkeypatch):
    mc = _model_catalog()
    planted = "C:/planted/hermes-root"

    def prepend_like_hermes():
        sys.path.insert(0, planted)  # what gateway/platforms/base.py does on import
        return {"connected": False, "reason": "Not connected"}

    monkeypatch.setattr(mc, "_subscription_state_unguarded", prepend_like_hermes)
    before = list(sys.path)
    try:
        assert mc._subscription_state() == {"connected": False, "reason": "Not connected"}
        assert sys.path == before and planted not in sys.path
    finally:
        sys.path[:] = before
        for name in [n for n in sys.modules if n == _PACKAGE_NAME or n.startswith(_PACKAGE_NAME + ".")]:
            sys.modules.pop(name, None)
