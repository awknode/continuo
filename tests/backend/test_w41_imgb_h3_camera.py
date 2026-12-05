"""w41 img-b F11: the compiled H3 camera sentence lands in the shot, not in retention_analysis.

Compile only (no ComfyUI, no network): a six-field References prompt whose retention_analysis names
``[Shot 1]`` gets the camera sentence after the ``[Shot 1]`` inside ``detailed_description``; the frame-0
alignment line naming ``<Picture 1>`` is written on Frames only.  A prompt without the six fields compiles as before.
"""

from __future__ import annotations

import importlib.util
import sys
import unittest

from tests.backend.helpers import repository_root

ROOT = repository_root()
FRAMES, REFS = "minimax-h3-frames-v1", "minimax-h3-references-v1"
ALIGN = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
SENTENCE = "The camera performs a Push In with large amplitude at slow speed: the subject grows much larger; edge objects slide out of frame."

SIX = ("subject_definitions:\n<Subject 1> is the woman whose face and coat come from <Picture 1>.\n\n"
       "summary:\n[reference generation] A woman walks along a pier.\n\n"
       "retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - face and coat stay the same.\n\n"
       "detailed_description:\nLive-action, cinematic.\n[Shot 1] A medium-wide shot frames <Subject 1> on a wooden pier at dusk.\n\n"
       "overall_soundscape:\nGulls and slapping water.\n\nnon_diegetic_music:\nN/A")


def _h3c():
    spec = importlib.util.spec_from_file_location("w41_imgb_h3c", ROOT / "backend" / "film-suite" / "dashboard" / "generation" / "h3_conditioning.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["w41_imgb_h3c"] = module
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop("w41_imgb_h3c", None)
    return module


def _scalars(**overrides):
    args = {"prompt": SIX, "duration_seconds": 5, "seed": 777, "aspect_ratio": "16:9 (Widescreen)", "megapixels": 0.5,
            "steps": 12, "sampler_name": "er_sde", "scheduler": "beta", "camera": {"move": "push_in"}}
    args.update(overrides)
    return args


class H3CameraPlacementTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.m = _h3c()
        cls.profiles = {t: cls.m.load_h3_profile(t, ROOT / "workflows") for t in (FRAMES, REFS)}

    def compile(self, target, args):
        plan = self.m.validate_args(target, args)
        media = {item["key"]: {"name": f"{'%064x' % i}.{'png' if item['kind'] == 'image' else 'mp4'} [temp]", "sha256": "%064x" % i}
                 for i, item in enumerate(self.m.media_items(plan), start=1)}
        profile = self.profiles[target]
        return self.m.compile_h3_conditioning_request(graph=profile.graph, manifest=profile.manifest, args=args, media=media)["graph"]["8"]["inputs"]["prompt"]

    def _sections(self, prompt):
        retention = prompt[prompt.index("retention_analysis:"):prompt.index("detailed_description:")]
        detailed = prompt[prompt.index("detailed_description:"):prompt.index("overall_soundscape:")]
        return retention, detailed

    def test_references_six_fields_camera_lands_in_detailed_description(self) -> None:
        prompt = self.compile(REFS, _scalars(reference_images=["C:/m/a.png"], keyframes=[{"source": "C:/m/k.png", "frame": 0}]))
        retention, detailed = self._sections(prompt)
        self.assertNotIn("The camera performs", retention)
        self.assertIn("[Shot 1] " + SENTENCE + " A medium-wide shot frames <Subject 1>", detailed)
        self.assertEqual(prompt.count("The camera performs"), 1)
        self.assertFalse(prompt.startswith(ALIGN), "References: <Picture 1> is a reference picture, not the frame-0 still")
        self.assertNotIn(ALIGN, prompt)
        self.assertEqual(prompt.replace("[Shot 1] " + SENTENCE + " ", "[Shot 1] ", 1), SIX)

    def test_frames_six_fields_camera_in_shot_and_frame0_line(self) -> None:
        prompt = self.compile(FRAMES, _scalars(keyframes=[{"source": "C:/m/k.png", "frame": 0}]))
        self.assertTrue(prompt.startswith(ALIGN + "\n\n"))
        retention, detailed = self._sections(prompt)
        self.assertNotIn("The camera performs", retention)
        self.assertIn("[Shot 1] " + SENTENCE, detailed)

    def test_detailed_description_without_label_opens_with_the_sentence(self) -> None:
        prompt = self.compile(REFS, _scalars(prompt=SIX.replace("[Shot 1] A medium", "A medium"), reference_images=["C:/m/a.png"]))
        _, detailed = self._sections(prompt)
        self.assertTrue(detailed.startswith("detailed_description:\n" + SENTENCE + " Live-action, cinematic."), detailed)

    def test_crlf_six_fields(self) -> None:
        prompt = self.compile(REFS, _scalars(prompt=SIX.replace("\n", "\r\n"), reference_images=["C:/m/a.png"]))
        _, detailed = self._sections(prompt)
        self.assertIn("[Shot 1] " + SENTENCE + " A medium-wide", detailed)

    def test_prompt_without_six_fields_compiles_as_before(self) -> None:
        plain = "[Shot 1] A red kite rises over a beach at dusk."
        self.assertEqual(self.compile(REFS, _scalars(prompt=plain, reference_images=["C:/m/a.png"])),
                         "[Shot 1] " + SENTENCE + " A red kite rises over a beach at dusk.")
        self.assertEqual(self.compile(FRAMES, _scalars(prompt=plain, keyframes=[{"source": "C:/m/k.png", "frame": 0}])),
                         ALIGN + "\n\n[Shot 1] " + SENTENCE + " A red kite rises over a beach at dusk.")


if __name__ == "__main__":
    unittest.main()
