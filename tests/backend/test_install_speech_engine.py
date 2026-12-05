import hashlib
import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_speech_installer_is_pinned_atomic_and_locatable(tmp_path, monkeypatch):
    installer = load('speech_installer', ROOT / 'scripts/install-speech-engine.py')
    speech = load('speech_detector', ROOT / 'backend/film-suite/dashboard/timeline/speech.py')
    data = b'fake onnx model'
    digest = hashlib.sha256(data).hexdigest()
    monkeypatch.setattr(installer, 'MODEL_SHA256', digest)
    monkeypatch.setattr(speech, 'MODEL_SHA256', digest)
    monkeypatch.setenv('FILM_SUITE_SPEECH_ENGINE_DIR', str(tmp_path))
    installer.install(tmp_path, data)
    assert speech.model_path().read_bytes() == data
    assert json.loads((tmp_path / 'engine.json').read_text())['model_sha256'] == digest
    with pytest.raises(ValueError):
        installer.install(tmp_path, b'wrong')
    assert speech.model_path().read_bytes() == data
    assert not list(tmp_path.glob('*.tmp'))
