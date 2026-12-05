"""Lane w24-rest AUD-143 (residual): pasted lyrics keep their own lines after alignment, also when the recognizer adds a
token the text does not hold. On 306caf0a one stray short token ("e", a breath read as a letter) was found by its letters
INSIDE a later word ("me"), the search jumped there, and every later line got the wrong start and end. Reference: LRC
editors / forced aligners (ctc-forced-aligner, WhisperX) keep the text's line breaks and map tokens to words, never to
letters in the middle of another word. Hyphen and apostrophe words still split by the aligner stay on their line.
"""
from __future__ import annotations

from tests.backend.test_w20_song_lyric_lines import _song_map, _w

LYRICS = "Don't stop me now\nI'm having such a good time\nTwenty-one candles burning bright\nrock 'n' roll"
ALIGNED = [_w("Don", 1.0, 1.2), _w("'t", 1.2, 1.3), _w("stop", 1.4, 1.8), _w("me", 1.8, 2.0), _w("now", 2.0, 2.5),
           _w("I", 4.0, 4.1), _w("'m", 4.1, 4.3), _w("having", 4.3, 4.8), _w("such", 4.8, 5.1), _w("a", 5.1, 5.2), _w("good", 5.2, 5.5), _w("time", 5.5, 6.0),
           _w("Twenty", 8.0, 8.4), _w("-one", 8.4, 8.7), _w("candles", 8.7, 9.2), _w("burning", 9.2, 9.6), _w("bright", 9.6, 10.0),
           _w("rock", 11.0, 11.3), _w("n", 11.3, 11.4), _w("roll", 11.4, 12.0)]
WANT = [("Don't stop me now", 1.0, 2.5), ("I'm having such a good time", 4.0, 6.0),
        ("Twenty-one candles burning bright", 8.0, 10.0), ("rock 'n' roll", 11.0, 12.0)]


def _lines(aligned):
    return [(ln["text"], ln["start"], ln["end"]) for ln in _song_map().lyric_lines(LYRICS, aligned)]


def test_hyphen_and_apostrophe_tokens_keep_every_line():
    assert _lines(ALIGNED) == WANT


def test_a_stray_letter_token_moves_no_line():
    stray = ALIGNED[:2] + [_w("e", 1.3, 1.35)] + ALIGNED[2:]
    assert _lines(stray) == WANT


def test_a_filler_word_not_in_the_text_stays_on_its_line():
    filler = ALIGNED[:5] + [_w("uh", 2.5, 2.7)] + ALIGNED[5:]
    assert _lines(filler) == [("Don't stop me now", 1.0, 2.7)] + WANT[1:]


def test_a_word_far_ahead_does_not_pull_the_search():
    # "bright" heard early (line 1) must not jump the search two lines ahead and take lines 2-3 with it
    early = ALIGNED[:4] + [_w("roll", 2.0, 2.1)] + ALIGNED[4:]
    assert _lines(early)[1:] == WANT[1:]
