"""Lane w47-r2 item 2 (cold review w47 rounds 4-5, H2): grants written before exact ids expire at the upgrade.

A grant row thex code wrote (no ``exact`` mark: s7's three columns, or s20's owner/kind/ops binding) bound its
operation by FIRST USE: whatever operation the page sent first under the action id became Hermes'. That is the race
the exact ids closed. From this version such a row grants nothing; the operations sent under it are the artist's.
Never contacts ComfyUI.
"""
from __future__ import annotations

import secrets
import sqlite3
import time
import unittest
from pathlib import Path

from tests.backend import test_w45_s9_bridge_job_author as s9


class OldGrantTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = s9.BridgeJobAuthorTests.asyncSetUp
    asyncTearDown = s9.BridgeJobAuthorTests.asyncTearDown
    edit = s9.BridgeJobAuthorTests.edit
    generate = s9.BridgeJobAuthorTests.generate
    authors = s9.BridgeJobAuthorTests.authors

    def old_grant(self, columns: str, values: tuple) -> str:
        action_id = "act_" + secrets.token_hex(16)
        path: Path = self.api._job_authors_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(str(path))
        try:
            with connection:
                connection.execute("CREATE TABLE IF NOT EXISTS vary_grants (action_id TEXT PRIMARY KEY, cells INTEGER NOT NULL, expires REAL NOT NULL)")
                have = {row[1] for row in connection.execute("PRAGMA table_info(vary_grants)")}
                for column in ("owner_scope", "kind", "ops"):
                    if column in columns and column not in have:
                        connection.execute(f"ALTER TABLE vary_grants ADD COLUMN {column} {'INTEGER' if column == 'ops' else 'TEXT'}")
                marks = ", ".join("?" * (len(values) + 1))
                connection.execute(f"INSERT INTO vary_grants (action_id, {columns}) VALUES ({marks})", (action_id, *values))
        finally:
            connection.close()
        return action_id

    async def test_a_grant_the_s7_code_wrote_no_longer_marks_the_first_operation(self) -> None:
        action_id = self.old_grant("cells, expires", (2, time.time() + 3600))
        self.assertEqual(self.authors(await self.edit(action_id, 2)), ["artist", "artist"])

    async def test_a_grant_the_s20_code_wrote_no_longer_marks_the_first_operation(self) -> None:
        action_id = self.old_grant("cells, expires, owner_scope, kind, ops", (1, time.time() + 3600, s9.support.SCOPE, "submit", 1))
        self.assertEqual(self.authors(await self.generate(action_id)), ["artist"])


if __name__ == "__main__":
    unittest.main()
