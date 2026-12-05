"""Lane compare: the Image bridge's compare and survey actions (state.compare, state.survey)."""
from __future__ import annotations

import unittest

from tests.backend.test_image_bridge import AGENT_PATH, BRIDGE_PATH, _load, snapshot

A = "imgjob_" + "a" * 32
B = "imgjob_" + "b" * 32
C = "imgjob_" + "c" * 32
IDS = ["imgjob_" + format(i, "x") * 32 for i in range(13)]


class ImageBridgeCompareTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("artist_agent_studio_image_bridge_compare_test", BRIDGE_PATH)

    def test_compare_payloads_are_canonical(self) -> None:
        check = self.bridge.validate_action_payload
        self.assertIn("compare", self.bridge.ALLOWED_ACTIONS)
        self.assertEqual(check("compare", {"a": A, "b": B}), {"a": A, "b": B})
        self.assertEqual(check("compare", {"a": A, "b": B, "mode": "slider", "wipe": 0.3, "zoom": 400}), {"a": A, "b": B, "mode": "slider", "wipe": 0.3, "zoom": 400.0})
        self.assertEqual(check("compare", {"a": A, "b": B, "mode": "side", "linked": False, "swap": True}), {"a": A, "b": B, "mode": "side", "linked": False, "swap": True})
        self.assertEqual(check("compare", {"zoom": "fit"}), {"zoom": "fit"})
        self.assertEqual(check("compare", {"swap": True}), {"swap": True})
        self.assertEqual(check("compare", {"wipe": 0}), {"wipe": 0.0})
        self.assertEqual(check("compare", {"close": True}), {"close": True})

    def test_compare_rejects_bad_payloads(self) -> None:
        bad = [
            {},
            {"a": A},
            {"b": B},
            {"a": A, "b": A},
            {"a": "imgjob_x", "b": B},
            {"a": A, "b": B, "mode": "survey"},
            {"a": A, "b": B, "wipe": 1.5},
            {"a": A, "b": B, "wipe": True},
            {"a": A, "b": B, "zoom": 5},
            {"a": A, "b": B, "zoom": 4000},
            {"a": A, "b": B, "zoom": "fill"},
            {"swap": "yes"},
            {"linked": 1},
            {"close": False},
            {"close": True, "mode": "side"},
            {"a": A, "b": B, "path": "C:/x"},
        ]
        for payload in bad:
            with self.subTest(payload=payload), self.assertRaises(self.bridge.ImageBridgeValidationError):
                self.bridge.validate_action_payload("compare", payload)

    def test_survey_payloads_are_canonical_and_strict(self) -> None:
        check = self.bridge.validate_action_payload
        self.assertIn("survey", self.bridge.ALLOWED_ACTIONS)
        self.assertEqual(check("survey", {"ids": [A, B]}), {"ids": [A, B]})
        self.assertEqual(check("survey", {"ids": IDS[1:13]}), {"ids": IDS[1:13]})
        for key in ("active", "remove", "pick"):
            self.assertEqual(check("survey", {key: C}), {key: C})
        self.assertEqual(check("survey", {"close": True}), {"close": True})
        bad = [
            {},
            {"ids": [A]},
            {"ids": IDS[0:13]},
            {"ids": [A, A]},
            {"ids": A},
            {"ids": [A, "x"]},
            {"active": "x"},
            {"remove": A, "pick": B},
            {"close": False},
            {"ids": [A, B], "active": A},
            {"open": True},
        ]
        for payload in bad:
            with self.subTest(payload=payload), self.assertRaises(self.bridge.ImageBridgeValidationError):
                check("survey", payload)

    def test_state_compare_and_survey_are_optional_and_bounded(self) -> None:
        validate = self.bridge._validate_state
        self.assertNotIn("compare", validate(snapshot()))
        self.assertNotIn("survey", validate(snapshot()))
        good_c = {"a": A, "b": B, "mode": "slider", "linked": True, "zoom": 400, "wipe": 0.36, "differs": ["Seed"], "a_label": "A · seed 42", "b_label": "B · seed 43", "loading": False}
        self.assertEqual(validate(snapshot(compare=good_c))["compare"], good_c)
        self.assertEqual(validate(snapshot(compare={**good_c, "differs": None}))["compare"]["differs"], None)
        good_s = {"ids": [A, B, C], "active": B, "differs": ["Seed"], "labels": ["1 · seed 42", "2 · seed 43", "3 · seed 44"], "loading": False}
        self.assertEqual(validate(snapshot(survey=good_s))["survey"], good_s)
        for compare in (
            {**good_c, "mode": "wipe"},
            {**good_c, "a": "x"},
            {**good_c, "wipe": 2},
            {**good_c, "linked": "yes"},
            {**good_c, "differs": "Seed"},
            {**good_c, "a_label": ""},
            {**good_c, "path": "C:/x"},
        ):
            with self.subTest(compare=compare), self.assertRaises(self.bridge.ImageBridgeValidationError):
                validate(snapshot(compare=compare))
        for survey in (
            {**good_s, "ids": [A]},
            {**good_s, "ids": IDS[0:13], "labels": ["x"] * 13, "active": IDS[0]},
            {**good_s, "ids": [A, A, C]},
            {**good_s, "active": "imgjob_" + "d" * 32},
            {**good_s, "labels": ["1", "2"]},
            {**good_s, "loading": 0},
        ):
            with self.subTest(survey=survey), self.assertRaises(self.bridge.ImageBridgeValidationError):
                validate(snapshot(survey=survey))

    def test_agent_tool_documents_compare_and_survey(self) -> None:
        text = AGENT_PATH.read_text(encoding="utf-8")
        self.assertIn("compare {a, b (job ids: the canvas picture, a take picture, History, Kept or Recent), mode?: side|slider", text)
        self.assertIn("survey {ids: [2..12 job ids]} | {active: id} | {remove: id} (never below 2) | {pick: id}", text)


if __name__ == "__main__":
    unittest.main()
