"""Lane w45-s14 item 3 (cold review of s11, Medium): an explicit zero-width policy in the refusal sanitiser.

s11's ``one_line`` replaced the categories Cc/Cf/Cs/Zl/Zp; U+034F COMBINING GRAPHEME JOINER is ``Mn`` and passed
unchanged (the review ran ``one_line('a\\u034fb')``), and the tests' category oracle repeated the implementation's blind
spot. The policy is now written down: the default-ignorable code points that are not legitimate text in an echoed key,
id, folder or name become a space - U+034F, U+115F/U+1160, U+17B4/U+17B5, U+180B-U+180F, U+3164, U+FFA0,
U+200B-U+200F (ZWJ U+200D included: refusal echoes are keys and names, not emoji prose), U+2060-U+206F, U+FEFF and the
tag block U+E0000-U+E0FFF - while ordinary combining accents (e + U+0301) and the text/emoji variation selectors
U+FE0E/U+FE0F stay. The oracle below is that explicit list, not the implementation's categories; it is checked on the
sanitiser itself, through one echoed key route (the Krea 2 render_spec validator) and the folder route.
Never contacts ComfyUI.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

from tests.backend import test_w45_s11_folder_scope as folder_scope
from tests.backend.helpers import repository_root

ROOT = repository_root()

# The policy, spelled out code point by code point (NOT derived from unicodedata).
HIDDEN = sorted(
    {0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x3164, 0xFFA0, 0xFEFF}
    | set(range(0x180B, 0x1810))
    | set(range(0x200B, 0x2010))
    | set(range(0x2060, 0x2070))
    | set(range(0xE0000, 0xE1000))
)
# A sample for the routes (every block of the list, first and last of each range).
ROUTE_SAMPLE = [0x034F, 0x115F, 0x1160, 0x17B4, 0x17B5, 0x180B, 0x180F, 0x3164, 0xFFA0, 0x200B, 0x200C, 0x200D,
                0x200E, 0x200F, 0x2060, 0x2064, 0x206F, 0xFEFF, 0xE0001, 0xE0041, 0xE007F, 0xE0100, 0xE0FFF]
KEPT = ["e\u0301", "Cafe\u0301", "\u2764\ufe0f", "\u2764\ufe0e", "\u00e9", "Stra\u00dfe", "\u6771\u4eac",
        "\ud55c\uae00", "\u0627\u0644\u0639\u0631\u0628\u064a\u0629", "na\u0308ive", "\u1100\u1161"]


def _load(relative: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


TEXT = _load("backend/film-suite/dashboard/studio_core/refusal_text.py", "w45_s14_refusal_text")
KREA = _load("backend/film-suite/dashboard/generation/krea2_render_spec.py", "w45_s14_krea2_render_spec")


def _hidden_left(text: str) -> list[str]:
    return [f"U+{ord(ch):04X}" for ch in text if ord(ch) in HIDDEN]


def test_every_listed_code_point_becomes_a_space():
    for point in HIDDEN:
        raw = "a" + chr(point) + "b"
        assert TEXT.one_line(raw) == "a b", f"U+{point:04X}"


def test_the_reviews_case_is_gone():
    assert TEXT.one_line("a\u034fb") == "a b"


@pytest.mark.parametrize("text", KEPT)
def test_accents_variation_selectors_and_ordinary_scripts_stay(text):
    assert TEXT.one_line(text) == text


@pytest.mark.parametrize("point", ROUTE_SAMPLE)
def test_a_render_spec_key_echo_carries_no_listed_code_point(point):
    raw = "bad" + chr(point) + "KEY"
    with pytest.raises(ValueError) as caught:
        KREA.validate_spec({**KREA.default_spec_v2(7, 1024, 1024), raw: 1}, check_files=False)
    message = str(caught.value)
    assert _hidden_left(message) == [], repr(message)
    assert "unexpected bad KEY" in message, message


def test_a_render_spec_key_with_an_accent_is_echoed_readably():
    with pytest.raises(ValueError) as caught:
        KREA.validate_spec({**KREA.default_spec_v2(7, 1024, 1024), "cafe\u0301": 1}, check_files=False)
    assert "cafe\u0301" in str(caught.value)


class ZeroWidthFolderTests(folder_scope.FolderScopeTests):
    async def test_listed_code_points_in_the_folder_become_spaces(self) -> None:
        hidden = "".join(chr(point) for point in ROUTE_SAMPLE)
        folder = "C:/in" + hidden + "x/Caf\u0065\u0301"
        answer = self.api._folder_refusal(self.api._FolderNotApproved(folder, self.api.ProjectReference(**self.ref())))
        self.assertEqual(answer["folder"], "C:/in" + " " * len(ROUTE_SAMPLE) + "x/Cafe\u0301", answer)
        for key in ("message", "folder", "scope_name"):
            self.assertEqual(_hidden_left(answer[key]), [], (key, answer[key]))
        self.assert_the_way_out(answer)

    async def test_a_real_folder_with_zero_width_characters_is_refused_without_them(self) -> None:
        odd = Path(self.tmp.name) / "out\u200dsi\u034fde\u2060"
        odd.mkdir()
        path = self.put(odd)
        out = await self.tool("continuo_image_import", **self.body(path))
        data = out["data"]
        self.assertEqual(data["reason_code"], "folder_not_approved", out)
        self.assertIn("out si de ", data["folder"], out)
        for key in ("message", "folder", "scope_name"):
            self.assertEqual(_hidden_left(data[key]), [], (key, data[key]))
        self.assert_the_way_out(data)


# Only this file's own tests run here; the inherited ones run in their own files.
for _name in [n for n in dir(folder_scope.FolderScopeTests) if n.startswith("test_")]:
    setattr(ZeroWidthFolderTests, _name, None)
