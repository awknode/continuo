"""Lane w20-song item AUD-143: pasted lyrics keep their own lines after alignment.

On 576677d1 ``lyric_lines`` cut the aligned word list by the WORD COUNT of each pasted line (``len(raw.split())``).
A forced aligner tokenises by its own rules (a hyphenated word as two words, an apostrophe contraction split, a lone
dash dropped), so one differing token shifts every later line onto the wrong words and times. Reference: LRC / lyric
editors and forced aligners (ctc-forced-aligner, WhisperX) keep the text's line breaks and map aligned words back onto
the text by characters. The fix maps each aligned word to its place in the lyric text by letters.
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_PATH = ROOT / "backend" / "film-suite" / "dashboard" / "music_core" / "song_map.py"


def _song_map():
    name = "w20_song_song_map_under_test"
    if name in sys.modules:
        return sys.modules[name]
    spec = importlib.util.spec_from_file_location(name, _PATH)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


LYRICS = "Paper-turns outside, la-da-la\nIt's just weather and that is all\n\n— rock 'n' roll —\nHow should I sing the tune I do?\n"


def _w(word, start, end):
    return {"word": word, "start": start, "end": end}


# The aligner's own tokens: hyphen words split, "It's" split at the apostrophe, the lone dashes dropped, "'n'" -> "n".
ALIGNED = [
    _w("Paper", 1.0, 1.4), _w("turns", 1.4, 1.9), _w("outside,", 2.0, 2.6), _w("la", 2.8, 3.0), _w("da", 3.0, 3.2), _w("la", 3.2, 3.6),
    _w("It", 5.0, 5.2), _w("'s", 5.2, 5.4), _w("just", 5.4, 5.8), _w("weather", 5.8, 6.3), _w("and", 6.3, 6.6), _w("that", 6.6, 6.9), _w("is", 6.9, 7.1), _w("all", 7.1, 7.6),
    _w("rock", 9.0, 9.4), _w("n", 9.4, 9.6), _w("roll", 9.6, 10.2),
    _w("How", 12.0, 12.4), _w("should", 12.4, 12.8), _w("I", 12.8, 13.0), _w("sing", 13.0, 13.4), _w("the", 13.4, 13.6), _w("tune", 13.6, 13.9), _w("I", 13.9, 14.1), _w("do?", 14.1, 14.8),
]


def test_pasted_lines_keep_their_words_when_the_aligner_splits_hyphens_and_apostrophes():
    lines = _song_map().lyric_lines(LYRICS, ALIGNED)
    got = [(ln["text"], ln["start"], ln["end"]) for ln in lines]
    assert got == [
        ("Paper-turns outside, la-da-la", 1.0, 3.6),
        ("It's just weather and that is all", 5.0, 7.6),
        ("— rock 'n' roll —", 9.0, 10.2),
        ("How should I sing the tune I do?", 12.0, 14.8),
    ], got


def test_aligner_merging_words_and_skipping_a_word_keeps_lines():
    # The aligner joins "any-thing" back to one token and drops a word it could not place ("oh"): the lines still hold.
    lyrics = "any thing goes\noh baby\nhold on"
    aligned = [_w("anything", 1.0, 2.0), _w("goes", 2.0, 2.5), _w("baby", 4.0, 4.6), _w("hold", 6.0, 6.4), _w("on", 6.4, 7.0)]
    got = [(ln["text"], ln["start"], ln["end"]) for ln in _song_map().lyric_lines(lyrics, aligned)]
    assert got == [("any thing goes", 1.0, 2.5), ("oh baby", 4.0, 4.6), ("hold on", 6.0, 7.0)], got


def test_equal_tokenisation_is_unchanged():
    lyrics = "one two\nthree four five"
    aligned = [_w("one", 0.0, 0.5), _w("two", 0.5, 1.0), _w("three", 2.0, 2.5), _w("four", 2.5, 3.0), _w("five", 3.0, 3.5)]
    got = [(ln["text"], ln["start"], ln["end"]) for ln in _song_map().lyric_lines(lyrics, aligned)]
    assert got == [("one two", 0.0, 1.0), ("three four five", 2.0, 3.5)]
