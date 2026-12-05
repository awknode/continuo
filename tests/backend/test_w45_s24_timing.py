import importlib.util
import json
import sys
from pathlib import Path
from unittest import mock


def test_s21_timing_script_loop_gap(capsys):
    path = Path(__file__).resolve().parents[2] / 'scripts/picture_publication_timing.py'
    spec = importlib.util.spec_from_file_location('s24_timing', path)
    module = importlib.util.module_from_spec(spec)
    with mock.patch.object(sys, 'path', list(sys.path)):
        spec.loader.exec_module(module)
        with mock.patch.object(sys, 'argv', [str(path), '--runs', '1']):
            assert module.main() == 0
    result = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    print(json.dumps(result))
    assert result['list_4x16MP']['largest_loop_gap_ms'] < 100
