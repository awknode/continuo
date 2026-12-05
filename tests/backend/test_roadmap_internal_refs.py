import importlib.util
from pathlib import Path


def test_internal_design_and_gate_references_are_marked():
    path = Path(__file__).resolve().parents[2] / 'scripts' / 'build-roadmap.py'
    spec = importlib.util.spec_from_file_location('roadmap_builder', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert 'DESIGN.md (internal)' in module._text({'was_en': 'As specified in DESIGN.md'})
    assert 'run-gate (internal)' in module._text({'was_en': 'Checked by run-gate'})
