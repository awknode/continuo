import json
from pathlib import Path


def test_disclosure_does_not_promise_recovery_before_ingested():
    disclosures = json.loads((Path(__file__).resolve().parents[2] / 'scripts/catalog-disclosures.json').read_text(encoding='utf-8'))
    text = next(x for x in disclosures['background_workers'] if x.startswith('picture bring-home:'))
    assert 'before the ingested ledger record' in text
    assert 'provider output is missing' in text
