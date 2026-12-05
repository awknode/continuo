"""Lane w47-r2 item 1 (cold review w47 rounds 4-5, H3): the stand-in pane learns the Hermes ids only from the action.

The cold review found the shared stand-in pane helper (tests/backend/exact_ops_fixture.py) reading the grant record to
pick the operation id of a submit, so a test's "other page operation" could silently be the granted one: the evidence
confirmed itself. The real pane (use-image-bridge.js registerBridgeOperations, bridge-operations.js) knows only the
``operation_ids`` the action carries. These guards hold the fixture to that: it never opens the job-authors record, and
without a carried id it makes a fresh one of its own (an artist's operation).
"""
from __future__ import annotations

import re
import sqlite3
from unittest import mock

from tests.backend import exact_ops_fixture as fixture


class Holder:
    pass


def _no_db(*_a, **_k):
    raise AssertionError("the stand-in pane opened a database")


def test_the_pane_takes_only_what_the_action_carried_and_never_reads_the_grant_record():
    holder = Holder()
    ids = ["imgop_" + "1" * 32, "imgop_" + "2" * 32]
    with mock.patch.object(sqlite3, "connect", _no_db):
        fixture.carry(holder, {"action_id": "act_" + "a" * 32, "action": "vary", "operation_ids": list(ids)})
        assert fixture.pane_operation(holder, "act_" + "a" * 32, "submit") == ids[0]
        assert fixture.pane_operation(holder, "act_" + "a" * 32, "submit") == ids[1]
        third = fixture.pane_operation(holder, "act_" + "a" * 32, "submit")  # none left: the pane's own id
        assert re.fullmatch(r"imgop_[0-9a-f]{32}", third) and third not in ids


def test_an_action_without_ids_and_another_route_get_fresh_ids():
    holder = Holder()
    with mock.patch.object(sqlite3, "connect", _no_db):
        fixture.carry(holder, {"action_id": "act_" + "b" * 32, "action": "generate_edit"})  # a backend without exact ids
        assert fixture.pane_operation(holder, "act_" + "b" * 32, "edit").startswith("imgop_")
        fixture.carry(holder, {"action_id": "act_" + "c" * 32, "action": "generate_edit", "operation_ids": ["imgop_" + "3" * 32]})
        assert fixture.pane_operation(holder, "act_" + "c" * 32, "submit") != "imgop_" + "3" * 32  # a submit is not the edit
        assert fixture.pane_operation(holder, "act_" + "c" * 32, "edit") == "imgop_" + "3" * 32
        assert fixture.pane_operation(holder, None, "submit") != "imgop_" + "3" * 32
