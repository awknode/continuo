"""Lane w45-s9 item 3: two threads opening a fresh job ledger at once; never contacts ComfyUI.

Seen by lane s8's probe (2 of 16 rounds): a swallowed ``OperationalError: table studio_jobs already exists`` from
``_comfy_store`` (bootstrap_1.py) on the first job of a fresh ledger. ``JobStore._migrate`` read ``user_version`` before
it took the write lock, so two openers both read 0 and both ran the create script; the second one's ``CREATE TABLE``
ran after the first had committed. Now the version is read under the write lock: one creator, the others find the
schema made. Every opener of a fresh ledger succeeds and the ledger is the one schema, once.
"""
from __future__ import annotations

import sqlite3
import tempfile
import threading
import unittest
from pathlib import Path

from tests.backend.helpers import load_repository_plugin_api


def _job_store():
    # job_store imports its package siblings; the plugin's own loader resolves them (no sys.path change).
    return load_repository_plugin_api()._comfy_job_store_module


class _Held:
    """A ledger connection that holds its opener at a barrier right after it read ``user_version`` (the moment s8's
    probe hit by chance), so every opener has read the version before any of them goes on. A barrier no other opener
    reaches in time (one already holds the write lock) lets it go on."""

    def __init__(self, connection: sqlite3.Connection, barrier: threading.Barrier) -> None:
        self._connection, self._barrier = connection, barrier

    def execute(self, sql: str, *args):
        cursor = self._connection.execute(sql, *args)
        if sql.strip().upper() == "PRAGMA USER_VERSION":
            rows = cursor.fetchall()
            try:
                self._barrier.wait(0.5)
            except threading.BrokenBarrierError:
                pass
            return _Rows(rows)
        return cursor

    def __getattr__(self, name: str):
        return getattr(self._connection, name)


class _Rows:
    def __init__(self, rows) -> None:
        self._rows = rows

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return self._rows


class FreshLedgerTests(unittest.TestCase):
    def test_openers_that_all_read_a_fresh_ledger_before_any_creates_it(self) -> None:
        module = _job_store()
        threads_n = 4
        with tempfile.TemporaryDirectory() as folder:
            for round_no in range(3):
                path = Path(folder) / f"held-{round_no}" / "generation-jobs.sqlite3"
                barrier = threading.Barrier(threads_n)

                class HeldStore(module.JobStore):
                    def _connect(self):
                        return _Held(super()._connect(), barrier)

                errors: list[str] = []

                def open_it() -> None:
                    try:
                        HeldStore(path)
                    except BaseException as exc:  # noqa: BLE001 - the test collects every failure
                        errors.append(f"{type(exc).__name__}: {exc}")

                threads = [threading.Thread(target=open_it) for _ in range(threads_n)]
                for thread in threads:
                    thread.start()
                for thread in threads:
                    thread.join(60)
                self.assertEqual(errors, [], f"round {round_no}")
                connection = sqlite3.connect(str(path))
                try:
                    self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], module.SCHEMA_VERSION)
                finally:
                    connection.close()

    THREADS = 8
    ROUNDS = 12

    def test_many_threads_open_one_fresh_ledger_at_once(self) -> None:
        module = _job_store()
        failures: list[str] = []
        with tempfile.TemporaryDirectory() as folder:
            for round_no in range(self.ROUNDS):
                path = Path(folder) / f"round-{round_no}" / "generation-jobs.sqlite3"
                start = threading.Barrier(self.THREADS)
                errors: list[str] = []

                def open_it() -> None:
                    try:
                        start.wait(5)
                        module.JobStore(path)
                    except BaseException as exc:  # noqa: BLE001 - the test collects every failure (as text: no frames kept)
                        errors.append(f"{type(exc).__name__}: {exc}")

                threads = [threading.Thread(target=open_it) for _ in range(self.THREADS)]
                for thread in threads:
                    thread.start()
                for thread in threads:
                    thread.join(30)
                failures += [f"round {round_no}: {e}" for e in errors]
                connection = sqlite3.connect(str(path))
                try:
                    self.assertEqual(connection.execute("PRAGMA user_version").fetchone()[0], module.SCHEMA_VERSION)
                    self.assertEqual(connection.execute("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'studio_jobs'").fetchone()[0], 1)
                finally:
                    connection.close()
            self.assertEqual(failures, [], f"{len(failures)} of {self.THREADS * self.ROUNDS} openers failed")

    def test_an_open_ledger_opens_again_unchanged(self) -> None:
        module = _job_store()
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "generation-jobs.sqlite3"
            module.JobStore(path)
            connection = sqlite3.connect(str(path))
            try:
                before = connection.execute("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").fetchall()
            finally:
                connection.close()
            module.JobStore(path)
            connection = sqlite3.connect(str(path))
            try:
                self.assertEqual(connection.execute("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").fetchall(), before)
            finally:
                connection.close()


if __name__ == "__main__":
    unittest.main()
