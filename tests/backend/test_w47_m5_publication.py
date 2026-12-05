import subprocess


def test_stuck_picture_publication_row():
    result = subprocess.run(["node", "checks/m5-publication.cjs"], capture_output=True, text=True)
    assert result.returncode == 0, result.stdout + result.stderr
