"""w45-s26 disclosed the authorship race (a page operation could take a Hermes grant first). w47-q4 item 1 bound the
Hermes mark to exact pre-allocated operation ids and removed the line. w47-r2 item 3 (cold review w47 rounds 4-5, H2):
the exact ids are no proof against a page that forges, and an unreadable record shows Hermes' work as the artist's, so
the true boundary is disclosed again in one plain sentence. This guard requires that sentence, once, and no claim of
the old race.

Changed by w47-r2 item 3: it asserted the disclosure was gone; it now asserts the one true sentence is there."""
import json
from pathlib import Path

SENTENCE = ("The Hermes mark follows the exact operations Hermes asked for; the page is trusted to use them only for that "
            "action, and when the record cannot be read the work is shown as the artist's.")


def test_the_authorship_boundary_is_disclosed_in_one_true_sentence():
    data = json.loads((Path(__file__).resolve().parents[2] / 'scripts/catalog-disclosures.json').read_text(encoding='utf8'))
    lines = [line for line in data['background_workers'] if 'Hermes mark' in line or 'Authorship' in line]
    assert lines == [SENTENCE], lines
    text = ' '.join(data['background_workers'])
    assert 'not yet to the exact operation' not in text
