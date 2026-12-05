"""w39-p2-tester2 item 4: a new project in a folder that does not exist names that fact (never "Project is unavailable")."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from tests.backend.helpers import load_repository_plugin_api


class MissingFolderCreateTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def test_create_in_a_missing_folder_names_the_fact_and_creates_nothing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "not-yet" / "My film"
            store = self.api._recent_project_store_factory()
            with self.assertRaises(self.api.studio_core.ProjectError) as raised:
                store.create_project(str(target), "My film")
            self.assertEqual(raised.exception.code, "project_folder_missing")
            answer = self.api._project_error_response(raised.exception)
            self.assertEqual(answer, {"error": {"code": "project_folder_missing", "message": "The chosen folder does not exist"}})
            self.assertFalse(target.exists())
            self.assertFalse(target.parent.exists())


if __name__ == "__main__":
    unittest.main()
