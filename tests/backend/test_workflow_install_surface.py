"""Every pinned workflow in the repository is an install surface.

The installer copies only the workflows the baseline names. A workflow directory left out of it
works in the repository (adapters fall back to repository/workflows) and is missing once installed,
so every edit or create through it fails before the image engine sees it. Found live: the
Qwen-Image edit workflows were never installed (Generative "could not make this edit").
"""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class WorkflowInstallSurfaceTests(unittest.TestCase):
    def test_every_workflow_directory_is_in_the_baseline(self):
        baseline = json.loads((ROOT / "docs/references/baseline.json").read_text(encoding="utf-8"))
        named = {entry["repository_path"] for entry in baseline["workflows"].values()}
        missing = []
        for directory in sorted((ROOT / "workflows").iterdir()):
            if not (directory / "manifest.json").is_file():
                continue
            # Every JSON of the workflow (vocals-rest.json, four-stems.json ... are loaded too), not two fixed names.
            for file in sorted(directory.glob("*.json")):
                relative = f"workflows/{directory.name}/{file.name}"
                if relative not in named:
                    missing.append(relative)
        self.assertEqual(missing, [], "workflows the installer would leave out")


class RefreshDiscoversWorkflowsTests(unittest.TestCase):
    def test_refresh_lists_every_json_of_a_new_workflow_directory(self):
        import importlib.util, tempfile
        spec = importlib.util.spec_from_file_location("verify_baseline_wf", ROOT / "scripts/verify-baseline.py")
        checker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(checker)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            wf = root / "workflows/audio-stems-v1"
            wf.mkdir(parents=True)
            for name in ("manifest.json", "four-stems.json", "vocals-rest.json"):
                (wf / name).write_text("{}", encoding="utf-8")
            (root / "workflows/notes").mkdir()  # no manifest: not a workflow
            (root / "workflows/notes/x.json").write_text("{}", encoding="utf-8")
            baseline_path = root / "baseline.json"
            baseline_path.write_text(json.dumps({"sources": {}, "workflows": {}, "packages": {}}), encoding="utf-8")
            baseline = checker.refresh_baseline(repository_root=root, baseline_path=baseline_path)
            paths = sorted(entry["repository_path"] for entry in baseline["workflows"].values())
            self.assertEqual(paths, ["workflows/audio-stems-v1/four-stems.json", "workflows/audio-stems-v1/manifest.json",
                                     "workflows/audio-stems-v1/vocals-rest.json"])


if __name__ == "__main__":
    unittest.main()
