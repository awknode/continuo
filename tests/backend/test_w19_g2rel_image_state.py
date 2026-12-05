"""Lane w19-g2rel IMG-104: "Image state is unavailable" on a home copied with cp -r.

Measured on the fresh bench (install 124 = 576677d1): a picture opens and Export writes the file (no error); the
installed receipt-key enrollment file passes the private-ACL check. A plain copy of the same file
(cp -r, as when a home is cloned) fails that check, and every Image route then answered the blanket
image_state_unavailable / "Image state is unavailable". Now the copied-home case is named: image_state_not_private
with its own message, on the enrollment boundary and on the route answer.
"""
from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

import pytest

from tests.backend.test_receipt_key_enrollment import load_module


def _copied_home(module, tmp: Path) -> Path:
    home = tmp / "profile"
    module.ReceiptKeyEnrollment.open(home)
    enrollment = home / "film-suite" / "receipt-key" / "enrollment-v1.json"
    assert enrollment.is_file()
    # cp -r: a new file with inherited (non-private) access rights and the same bytes.
    data = enrollment.read_bytes()
    enrollment.unlink()
    plain = tmp / "plain.json"
    plain.write_bytes(data)
    if os.name != "nt":
        plain.chmod(0o644)
    shutil.move(str(plain), str(enrollment))
    return home


def test_copied_enrollment_file_is_named_not_private():
    module = load_module()
    with tempfile.TemporaryDirectory() as directory:
        home = _copied_home(module, Path(directory))
        with pytest.raises(module.ReceiptKeyEnrollmentError) as caught:
            module.ReceiptKeyEnrollment.open(home)
        assert caught.value.code == "image_state_not_private"
        assert caught.value.reason_code == "image_state_not_private"


def test_route_answer_names_the_copied_home():
    from tests.backend.helpers import load_repository_plugin_api  # noqa: PLC0415
    api = load_repository_plugin_api()
    module = load_module()
    exc = module.ReceiptKeyEnrollmentError("image_state_not_private")
    mapped = api._ImageFilmCompositionError("image_state_not_private")
    answer = api._image_film_error_response(mapped)
    assert answer["error"] == {
        "code": "image_state_not_private",
        "message": "Image state files lost their private access rights (copied home folder)",
    }, answer
    assert exc.code == "image_state_not_private"
    # The blanket code keeps its own text for every other cause.
    assert api._image_film_error_response(api._ImageFilmCompositionError("image_state_unavailable"))["error"] == {
        "code": "image_state_unavailable", "message": "Image state is unavailable"}
