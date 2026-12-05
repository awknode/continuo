"""Lane w47-p2: the Video page sends Generate into the shared take line (A7 item 1, cr46 #3).

Runs the renderer checks that load the REAL hook sources (use-shoot-submission.js, use-shoot-jobs.js,
legacy-state-migration.js) against fake REST: Generate goes to /submit while a take runs; a waiting receipt is a job
with its place, polled without the age cap, cancellable with the Jobs /cancel body; a saved 1.1.x Video state is sent
once, in saved order (fixture tests/fixtures/saved-video-1.1.x.json).
"""
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.parametrize('check', ['p2-line.cjs', 'p2-receipt.cjs', 'p2-saved.cjs'])
def test_video_page_shared_take_line(check):
    result = subprocess.run(['node', str(ROOT / 'checks' / check)], cwd=ROOT, capture_output=True, text=True,
                            encoding='utf-8', errors='replace', timeout=120)
    assert result.returncode == 0, result.stdout + result.stderr
