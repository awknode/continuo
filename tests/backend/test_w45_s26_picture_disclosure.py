import json
from pathlib import Path


def test_picture_disclosure_limits_overdue_to_listed_rows_and_status_fetch_has_no_deadline():
    data = json.loads((Path(__file__).resolve().parents[2] / 'scripts/catalog-disclosures.json').read_text(encoding='utf8'))
    text = next(x for x in data['background_workers'] if x.startswith('picture bring-home:'))
    assert 'when that job is in the listed rows' in text
    assert 'status fetch has no deadline' in text
    assert 'a later Jobs look can finish it without fetching again' in text
    assert 'it may need to be fetched again' in text
    assert 'oldest eligible owned job first, at most 2 runs per call' in text
    assert 'before the ingested ledger record' in text
    assert 'provider output is missing' in text
    assert 'submit a new run' in text
    assert 'not recovered from the stage' in text
    assert '2,000' not in text
