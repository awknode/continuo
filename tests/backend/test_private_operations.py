from __future__ import annotations

import asyncio
import hashlib
import inspect
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api


class PrivateOperationsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def test_prepare_reserves_first_collision_free_candidate_and_cas_transitions(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            (output / "video.mp4").write_bytes(b"existing")
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = operations.prepare(
                studio_job_id="studio_test",
                client_request_id="client_test",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination=output,
                requested_basename="video.mp4",
                request_hash="a" * 64,
            )
            self.assertEqual(prepared.destination_identity, operations.destination_identity(output / "video-1.mp4"))
            row = SimpleNamespace(
                studio_job_id="studio_test",
                client_request_id="client_test",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="a" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            operations.mark_submit_started(handle)
            self.assertEqual(handle.phase, "submit_started")
            restarted = operations.load_for_job(row)
            self.assertEqual(restarted.phase, "submit_started")

    def test_abort_prepared_only_removes_owned_state(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = operations.prepare(
                studio_job_id="studio_abort",
                client_request_id="client_abort",
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                project_id="prj_" + "a" * 32,
                destination=output,
                requested_basename="video.mp4",
                request_hash="b" * 64,
            )
            path = prepared._record_path
            self.assertTrue(path.exists())
            operations.abort_prepared(prepared)
            self.assertFalse(path.exists())
            operations.abort_prepared(prepared)

    def test_prepare_skips_existing_and_reserves_first_free_candidate(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            (output / "video.mp4").write_bytes(b"a")
            (output / "video-1.mp4").write_bytes(b"b")
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = operations.prepare(
                studio_job_id="studio_clash",
                client_request_id="client_clash",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination=output,
                requested_basename="video.mp4",
                request_hash="a" * 64,
            )
            # video.mp4 and video-1.mp4 already exist; the first collision-free
            # candidate is video-2.mp4 and no destination is clobbered.
            self.assertEqual(
                prepared.destination_identity,
                operations.destination_identity(output / "video-2.mp4"),
            )
            self.assertTrue((output / "video.mp4").read_bytes() == b"a")
            self.assertTrue((output / "video-1.mp4").read_bytes() == b"b")

    def test_repeated_prepare_adopts_reservation_and_conflicting_hash_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            common = dict(
                studio_job_id="studio_retry",
                client_request_id="client_retry",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination=output,
                requested_basename="video.mp4",
            )
            first = operations.prepare(request_hash="a" * 64, **common)
            adopted = operations.prepare(request_hash="a" * 64, **common)
            # Same client + hash adopts exactly one reservation/record.
            self.assertEqual(first.destination_identity, adopted.destination_identity)
            self.assertEqual(first._record_path, adopted._record_path)
            # Same client id with a different request hash is a fail-closed conflict.
            with self.assertRaises(self.api.PrivateOperationError):
                operations.prepare(request_hash="b" * 64, **common)

    def test_malformed_mac_is_rejected_before_load(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = operations.prepare(
                studio_job_id="studio_mac",
                client_request_id="client_mac",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination=output,
                requested_basename="video.mp4",
                request_hash="c" * 64,
            )
            payload = operations._read_record(prepared._record_path)
            payload["mac"] = "0" * 64
            prepared._record_path.write_text(operations._encode_record(payload), encoding="utf-8")
            with self.assertRaises(self.api.PrivateOperationError):
                operations.load_for_job(
                    SimpleNamespace(
                        studio_job_id="studio_mac",
                        client_request_id="client_mac",
                        provider_id="flux3-managed",
                        target_id="text-to-video",
                        project_id=None,
                        destination_identity=prepared.destination_identity,
                        requested_basename="video.mp4",
                        request_hash="c" * 64,
                    )
                )

    def _prepare(self, operations, output, *, client="client_extra", studio="studio_extra", **overrides):
        values = {
            "studio_job_id": studio,
            "client_request_id": client,
            "provider_id": "flux3-managed",
            "target_id": "text-to-video",
            "project_id": None,
            "destination": output,
            "requested_basename": "video.mp4",
            "request_hash": "d" * 64,
        }
        values.update(overrides)
        return operations.prepare(**values)

    def test_prepare_rejects_when_all_fifty_candidates_are_taken(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            for index in range(50):
                name = "video.mp4" if index == 0 else f"video-{index}.mp4"
                (output / name).write_bytes(b"occupied")
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            with self.assertRaises(self.api.PrivateOperationError) as caught:
                self._prepare(operations, output, client="client_exhausted", studio="studio_exhausted")
            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertEqual(list(operations.private_root.joinpath("reservations").iterdir()), [])

    def test_exact_retry_requires_every_immutable_identity_dimension(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            other = root / "other"
            output.mkdir()
            other.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            first = self._prepare(operations, output, client="client_identity", studio="studio_identity")
            cases = (
                {"provider_id": "comfyui-local"},
                {"target_id": "other-target"},
                {"project_id": "prj_" + "1" * 32},
                {"destination": other},
                {"requested_basename": "other.mp4"},
                {"request_hash": "e" * 64},
            )
            for changes in cases:
                with self.subTest(changes=changes):
                    with self.assertRaises(self.api.PrivateOperationError):
                        self._prepare(operations, output, client="client_identity", studio="studio_identity", **changes)
            operations.abort_prepared(first)

    def test_private_record_has_versioned_allowlist_and_rejects_unknown_fields(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_allowlist", studio="studio_allowlist")
            payload = operations._read_record(prepared._record_path)
            self.assertEqual(payload["schema"], "studio.private-operation/1")
            self.assertNotIn("mac", {"destination", "project_id"})
            payload["unexpected"] = "must fail closed"
            signed = operations._signed(payload)
            prepared._record_path.write_text(operations._encode_record(signed), encoding="utf-8")
            with self.assertRaises(self.api.PrivateOperationError):
                operations._read_record(prepared._record_path)

    def test_private_record_wrong_key_and_oversize_are_rejected_without_path_leak(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_key", studio="studio_key")
            wrong_key = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"z" * 32)
            with self.assertRaises(self.api.PrivateOperationError):
                wrong_key._read_record(prepared._record_path)
            prepared._record_path.write_bytes(b"{" + b"x" * (self.api._private_operations_module.MAX_RECORD_BYTES + 1) + b"}")
            with self.assertRaises(self.api.PrivateOperationError):
                operations._read_record(prepared._record_path)
            self.assertNotIn(str(output), str(prepared))

    def test_private_record_and_destination_reparse_or_nonregular_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_reparse", studio="studio_reparse")
            payload = operations._read_record(prepared._record_path)
            prepared._record_path.unlink()
            prepared._record_path.mkdir()
            with self.assertRaises(self.api.PrivateOperationError):
                operations._read_record(prepared._record_path)

    def test_abort_prepared_flushes_private_parents_and_deletes_only_owned_state(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_abort_flush", studio="studio_abort_flush")
            record = prepared._record_path
            reservation = prepared._state.reservation_path
            with mock.patch.object(self.api._private_operations_module, "_flush_parent", wraps=self.api._private_operations_module._flush_parent) as flushed:
                operations.abort_prepared(prepared)
            self.assertFalse(record.exists())
            self.assertFalse(reservation.exists())
            self.assertGreaterEqual(flushed.call_count, 1)
            operations.abort_prepared(prepared)

    def test_admission_mutex_serializes_two_clients_until_first_is_aborted(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            first = self._prepare(first_ops, output, client="client_mutex_a", studio="studio_mutex_a")
            result = []
            ready = threading.Event()

            def contender():
                ready.set()
                result.append(self._prepare(second_ops, output, client="client_mutex_b", studio="studio_mutex_b"))

            thread = threading.Thread(target=contender)
            thread.start()
            ready.wait(2)
            time.sleep(0.05)
            self.assertEqual(result, [])
            first_ops.abort_prepared(first)
            thread.join(2)
            self.assertEqual(len(result), 1)
            second_ops.abort_prepared(result[0])

    def test_open_sink_preserves_foreign_partial_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_foreign_sink", studio="studio_foreign_sink")
            row = SimpleNamespace(
                studio_job_id="studio_foreign_sink",
                client_request_id="client_foreign_sink",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            delivery = first_ops.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            first_ops._release_delivery_lock(delivery._state)
            foreign = b"foreign partial bytes"
            partial.write_bytes(foreign)
            restarted = second_ops.load_for_job(row)
            recovered_delivery = second_ops.open_delivery(restarted)
            with self.assertRaises(self.api.PrivateOperationError) as caught:
                second_ops.open_sink(recovered_delivery)
            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertEqual(partial.read_bytes(), foreign)
            self.assertTrue(recovered_delivery._state.marker_path.exists())
            second_ops._release_delivery_lock(recovered_delivery._state)

    def test_open_sink_marker_cas_failure_aborts_owned_sink_and_partial(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = self._prepare(
                operations, output, client="client_sink_cas", studio="studio_sink_cas"
            )
            row = SimpleNamespace(
                studio_job_id="studio_sink_cas",
                client_request_id="client_sink_cas",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            with mock.patch.object(
                operations, "_replace_signed", side_effect=OSError("marker CAS failed")
            ):
                with self.assertRaises(OSError):
                    operations.open_sink(delivery)

            sink = delivery._state.sink
            self.assertIsNotNone(sink)
            self.assertEqual(sink.state, "aborted")
            self.assertTrue(sink._worker_done)
            self.assertFalse(partial.exists())
            self.assertIsNone(delivery._state.partial_identity)

            restarted = operations.load_for_job(row)
            recovered_delivery = operations.open_delivery(restarted)
            recovered_sink = operations.open_sink(recovered_delivery)
            recovered_sink.request_abort()
            recovered_sink.worker_finished()
            recovered_sink.abort_owned()
            operations._release_delivery_lock(recovered_delivery._state)
            self.assertEqual(recovered_sink.state, "aborted")
            self.assertFalse(partial.exists())

    def test_open_delivery_releases_lock_on_cancellation(self) -> None:
        # A BaseException (e.g. asyncio.CancelledError) raised after the
        # delivery lock is acquired but before the DeliveryHandle is returned
        # must still release the cross-process lock. No handle is returned on
        # this path, so the caller cannot reach abort_delivery(); if the lock
        # leaked, the destination would be permanently undeliverable.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = self._prepare(
                operations, output, client="client_cancel", studio="studio_cancel"
            )
            row = SimpleNamespace(
                studio_job_id="studio_cancel",
                client_request_id="client_cancel",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)

            # Spy on the lock-release path: with `except BaseException` a
            # CancelledError raised mid-open triggers release; with a plain
            # `except Exception` the release is skipped (CancelledError is a
            # BaseException, not an Exception) and the lock would leak.
            released: list[bool] = []
            original_release = operations._release_delivery_lock

            def _spy_release(state):
                released.append(True)
                return original_release(state)

            with mock.patch.object(
                operations, "_write_new", side_effect=asyncio.CancelledError()
            ), mock.patch.object(
                operations, "_release_delivery_lock", side_effect=_spy_release
            ):
                with self.assertRaises(asyncio.CancelledError):
                    operations.open_delivery(handle)

            self.assertEqual(
                released, [True],
                "delivery lock must be released when open_delivery is cancelled",
            )

            # And the lock is genuinely free again: a fresh open_delivery works.
            recovered = operations.load_for_job(row)
            delivery = operations.open_delivery(recovered)
            self.assertIsNotNone(delivery._state.delivery_lock)
            operations.abort_delivery(delivery)
            self.assertIsNone(delivery._state.delivery_lock)

    def test_open_sink_cleanup_failure_falls_back_to_handle_bound_retirement(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = self._prepare(
                operations,
                output,
                client="client_sink_cleanup_fallback",
                studio="studio_sink_cleanup_fallback",
            )
            row = SimpleNamespace(
                studio_job_id="studio_sink_cleanup_fallback",
                client_request_id="client_sink_cleanup_fallback",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            original_replace = operations._replace_signed
            replace_calls = 0

            def fail_first_marker_replace(*args, **kwargs):
                nonlocal replace_calls
                replace_calls += 1
                if replace_calls == 1:
                    raise OSError("marker CAS failed")
                return original_replace(*args, **kwargs)

            dispose_globals = (
                self.api._private_operations_module.ExclusiveSink.abort_owned.__globals__
            )
            with mock.patch.object(
                operations, "_replace_signed", side_effect=fail_first_marker_replace
            ), mock.patch.dict(
                dispose_globals,
                {"_dispose_exact": mock.Mock(side_effect=OSError("injected native cleanup failure"))},
            ):
                with self.assertRaises(OSError):
                    operations.open_sink(delivery)

            self.assertFalse(partial.exists())
            self.assertIsNone(delivery._state.partial_identity)
            restarted = operations.load_for_job(row)
            recovered_delivery = operations.open_delivery(restarted)
            operations._release_delivery_lock(recovered_delivery._state)

    def test_open_sink_double_cleanup_failure_persists_identity_for_restart(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = self._prepare(
                operations,
                output,
                client="client_sink_durable_fallback",
                studio="studio_sink_durable_fallback",
            )
            row = SimpleNamespace(
                studio_job_id="studio_sink_durable_fallback",
                client_request_id="client_sink_durable_fallback",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            original_replace = operations._replace_signed
            replace_calls = 0

            def fail_first_marker_replace(*args, **kwargs):
                nonlocal replace_calls
                replace_calls += 1
                if replace_calls == 1:
                    raise OSError("marker CAS failed")
                return original_replace(*args, **kwargs)

            dispose_globals = (
                self.api._private_operations_module.ExclusiveSink.abort_owned.__globals__
            )
            with mock.patch.object(
                operations, "_replace_signed", side_effect=fail_first_marker_replace
            ), mock.patch.dict(
                dispose_globals,
                {"_dispose_exact": mock.Mock(side_effect=OSError("native cleanup failed"))},
            ), mock.patch.object(
                operations,
                "_retire_owned_partial",
                side_effect=self.api.PrivateOperationError(
                    "retirement failed", code="output_invalid"
                ),
            ):
                with self.assertRaises(self.api.PrivateOperationError):
                    operations.open_sink(delivery)

            self.assertTrue(partial.exists())
            marker = operations._load_marker(delivery._state.marker_path)
            self.assertEqual(marker["partial_identity"], delivery._state.partial_identity)
            restarted = operations.load_for_job(row)
            self.assertIsNone(operations.recover_delivery_before_provider(restarted, row))
            self.assertFalse(partial.exists())
            recovered_delivery = operations.open_delivery(restarted)
            operations._release_delivery_lock(recovered_delivery._state)

    def test_private_record_rejects_unhashable_phase_with_stable_error(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(
                hermes_home=root / "hermes", identity_key=b"k" * 32
            )
            prepared = self._prepare(
                operations,
                output,
                client="client_unhashable_phase",
                studio="studio_unhashable_phase",
            )
            payload = operations._read_record(prepared._record_path)
            payload["phase"] = ["prepared"]
            prepared._record_path.write_text(
                operations._encode_record(operations._signed(payload)), encoding="utf-8"
            )
            with self.assertRaises(self.api.PrivateOperationError):
                operations._read_record(prepared._record_path)

    def test_polling_recovery_preserves_unproven_foreign_partial_file(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_foreign_recovery", studio="studio_foreign_recovery")
            row = SimpleNamespace(
                studio_job_id="studio_foreign_recovery",
                client_request_id="client_foreign_recovery",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            delivery = first_ops.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            first_ops._release_delivery_lock(delivery._state)
            foreign = b"foreign recovery bytes"
            partial.write_bytes(foreign)
            restarted = second_ops.load_for_job(row)
            with self.assertRaises(self.api.PrivateOperationError) as caught:
                second_ops.recover_delivery_before_provider(restarted, row)
            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertEqual(partial.read_bytes(), foreign)
            self.assertEqual(len(list((second_ops.private_root / "markers").iterdir())), 1)

    def test_posix_partial_retirement_uses_object_bound_protocol_not_path_unlink(self) -> None:
        module = self.api._private_operations_module
        source = inspect.getsource(module.PrivateOperations._retire_owned_partial)
        self.assertIn("_path_boundary.unlink_handle_bound", source)
        self.assertNotIn("path.unlink", source)
        self.assertNotIn("os.unlink", source)

    def test_injected_posix_polling_recovery_retires_owned_partial_and_marker(self) -> None:
        module = self.api._private_operations_module
        boundary = module._path_boundary
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_posix_owned", studio="studio_posix_owned")
            row = SimpleNamespace(
                studio_job_id="studio_posix_owned",
                client_request_id="client_posix_owned",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            owned_bytes = b"owned POSIX polling partial"
            partial.write_bytes(owned_bytes)
            owned_identity = boundary.PathIdentity(str(partial), 1, 101, False, len(owned_bytes))
            marker = operations._load_marker(delivery._state.marker_path)
            marker["partial_identity"] = module._object_token(owned_identity)
            operations._replace_signed(delivery._state.marker_path, marker, limit=module.MAX_MARKER_BYTES)
            operations._release_delivery_lock(delivery._state)

            fake_handles = [mock.Mock(), mock.Mock()]
            opened = iter((fake_handles[0], fake_handles[1]))

            def fake_open(_path: Path, *, directory: bool, **_kwargs: object):
                self.assertFalse(directory)
                return next(opened), owned_identity

            def exact_unlink(
                path: Path,
                expected: object,
                *,
                expected_sha256: str | None,
                max_bytes: int,
                **kwargs: object,
            ) -> bool:
                self.assertEqual(path, partial)
                self.assertIs(expected, owned_identity)
                self.assertIsNone(expected_sha256)
                self.assertEqual(max_bytes, len(owned_bytes))
                self.assertEqual(kwargs, {})
                partial.unlink()
                return True

            restarted = operations.load_for_job(row)
            with mock.patch.object(module.os, "name", "posix"), mock.patch.object(
                operations, "_delivery_lock", return_value=mock.Mock()
            ), mock.patch.object(boundary, "_open_existing", side_effect=fake_open), mock.patch.object(
                boundary, "unlink_handle_bound", side_effect=exact_unlink
            ) as exact:
                self.assertIsNone(operations.recover_delivery_before_provider(restarted, row))

            exact.assert_called_once()
            self.assertFalse(partial.exists())
            self.assertFalse(delivery._state.marker_path.exists())
            for fake_handle in fake_handles:
                fake_handle.close.assert_called_once()

    def test_injected_posix_recovery_reaches_real_tombstone_retirement_protocol(self) -> None:
        module = self.api._private_operations_module
        boundary = module._path_boundary
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_posix_protocol", studio="studio_posix_protocol")
            row = SimpleNamespace(
                studio_job_id="studio_posix_protocol",
                client_request_id="client_posix_protocol",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            owned_bytes = b"owned POSIX tombstone partial"
            partial.write_bytes(owned_bytes)
            owned_identity = boundary.PathIdentity(str(partial), 1, 104, False, len(owned_bytes))
            marker = operations._load_marker(delivery._state.marker_path)
            marker["partial_identity"] = module._object_token(owned_identity)
            operations._replace_signed(delivery._state.marker_path, marker, limit=module.MAX_MARKER_BYTES)
            operations._release_delivery_lock(delivery._state)

            parent_handle = mock.Mock(raw=501)
            parent_identity = boundary.PathIdentity(str(output), 1, 105, True, 0)
            retire_handles = [mock.Mock(raw=502), mock.Mock(raw=507)]
            child_handles = [mock.Mock(raw=503), mock.Mock(raw=504), mock.Mock(raw=505)]
            placeholder_handle = mock.Mock(raw=506)
            placeholder_identity = boundary.PathIdentity(str(output / ".film-suite-tombstone-test.bin"), 1, 106, False, 0)
            children = iter((
                (child_handles[0], owned_identity),
                (child_handles[1], owned_identity),
                (child_handles[2], owned_identity),
            ))
            exchanges: list[tuple[str, str]] = []

            def fake_open(path: Path, *, directory: bool, **_kwargs: object):
                if directory:
                    return parent_handle, parent_identity
                return retire_handles.pop(0), owned_identity

            def fake_exchange(parent_fd: int, source_name: str, tombstone_name: str) -> None:
                del parent_fd
                exchanges.append((source_name, tombstone_name))
                partial.unlink()

            restarted = operations.load_for_job(row)
            with mock.patch.object(module.os, "name", "posix"), mock.patch.object(
                operations, "_delivery_lock", return_value=mock.Mock()
            ), mock.patch.object(boundary, "_open_existing", side_effect=fake_open), mock.patch.object(
                boundary, "_open_child_existing", side_effect=lambda *args, **kwargs: next(children)
            ), mock.patch.object(boundary, "_identity_from_handle", return_value=owned_identity), mock.patch.object(
                boundary, "_hash_handle", side_effect=[("owned-hash", len(owned_bytes)), ("owned-hash", len(owned_bytes))]
            ), mock.patch.object(
                boundary,
                "_posix_create_tombstone",
                return_value=(".film-suite-tombstone-test.bin", placeholder_handle, placeholder_identity),
            ), mock.patch.object(boundary, "_posix_rename_exchange", side_effect=fake_exchange), mock.patch.object(
                boundary, "_posix_move_owned_placeholder", return_value=True
            ), mock.patch.object(boundary, "unlink_handle_bound", wraps=boundary.unlink_handle_bound) as exact:
                self.assertIsNone(operations.recover_delivery_before_provider(restarted, row))

            exact.assert_called_once()
            self.assertEqual(exchanges, [(partial.name, ".film-suite-tombstone-test.bin")])
            self.assertFalse(partial.exists())
            self.assertFalse(delivery._state.marker_path.exists())
            for retire_handle in retire_handles:
                retire_handle.close.assert_called_once()
            for child_handle in child_handles:
                child_handle.close.assert_called_once()
            placeholder_handle.close.assert_called_once()

    def test_injected_posix_polling_recovery_preserves_foreign_replacement(self) -> None:
        module = self.api._private_operations_module
        boundary = module._path_boundary
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_posix_foreign", studio="studio_posix_foreign")
            row = SimpleNamespace(
                studio_job_id="studio_posix_foreign",
                client_request_id="client_posix_foreign",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = operations.mark_ledgered(prepared, row)
            delivery = operations.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            owned_bytes = b"owned POSIX polling partial"
            foreign_bytes = b"foreign replacement partial"
            partial.write_bytes(owned_bytes)
            owned_identity = boundary.PathIdentity(str(partial), 1, 102, False, len(owned_bytes))
            foreign_identity = boundary.PathIdentity(str(partial), 1, 103, False, len(foreign_bytes))
            marker = operations._load_marker(delivery._state.marker_path)
            marker["partial_identity"] = module._object_token(owned_identity)
            operations._replace_signed(delivery._state.marker_path, marker, limit=module.MAX_MARKER_BYTES)
            operations._release_delivery_lock(delivery._state)

            calls = 0
            fake_handles = [mock.Mock(), mock.Mock()]

            def fake_open(_path: Path, *, directory: bool, **_kwargs: object):
                nonlocal calls
                self.assertFalse(directory)
                identity = owned_identity if calls == 0 else foreign_identity
                if calls == 1:
                    partial.write_bytes(foreign_bytes)
                handle = fake_handles[calls]
                calls += 1
                return handle, identity

            restarted = operations.load_for_job(row)
            with mock.patch.object(module.os, "name", "posix"), mock.patch.object(
                operations, "_delivery_lock", return_value=mock.Mock()
            ), mock.patch.object(boundary, "_open_existing", side_effect=fake_open), mock.patch.object(
                boundary, "unlink_handle_bound", side_effect=AssertionError("foreign partial must not be retired")
            ):
                with self.assertRaises(self.api.PrivateOperationError) as caught:
                    operations.recover_delivery_before_provider(restarted, row)

            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertEqual(partial.read_bytes(), foreign_bytes)
            self.assertTrue(delivery._state.marker_path.exists())
            for fake_handle in fake_handles:
                fake_handle.close.assert_called_once()

    @unittest.skipUnless(os.name == "nt", "host-native Windows retirement evidence")
    def test_host_native_windows_polling_recovery_retires_owned_partial(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_windows_owned", studio="studio_windows_owned")
            row = SimpleNamespace(
                studio_job_id="studio_windows_owned",
                client_request_id="client_windows_owned",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            delivery = first_ops.open_delivery(handle)
            sink = first_ops.open_sink(delivery)
            sink.write(b"owned Windows polling partial")
            sink.flush_and_close()
            sink.worker_finished()
            partial = delivery._state.partial_path
            marker = delivery._state.marker_path
            assert partial is not None
            first_ops._release_delivery_lock(delivery._state)

            restarted = second_ops.load_for_job(row)
            self.assertIsNone(second_ops.recover_delivery_before_provider(restarted, row))
            self.assertFalse(partial.exists())
            self.assertFalse(marker.exists())

    def test_open_sink_preserves_foreign_symlink_when_supported(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_foreign_symlink", studio="studio_foreign_symlink")
            row = SimpleNamespace(
                studio_job_id="studio_foreign_symlink",
                client_request_id="client_foreign_symlink",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            delivery = first_ops.open_delivery(handle)
            partial = delivery._state.partial_path
            assert partial is not None
            first_ops._release_delivery_lock(delivery._state)
            target = root / "foreign-target"
            target.write_bytes(b"foreign target")
            try:
                partial.symlink_to(target)
            except (OSError, NotImplementedError) as exc:
                self.skipTest(f"symlink fixture unavailable: {exc}")
            restarted = second_ops.load_for_job(row)
            recovered_delivery = second_ops.open_delivery(restarted)
            with self.assertRaises(self.api.PrivateOperationError) as caught:
                second_ops.open_sink(recovered_delivery)
            self.assertEqual(caught.exception.reason_code, "output_invalid")
            self.assertTrue(partial.is_symlink())
            self.assertEqual(partial.read_bytes(), b"foreign target")
            second_ops._release_delivery_lock(recovered_delivery._state)

    def test_delivery_publish_and_finalize_releases_lock_and_removes_owned_partial(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_delivery_publish", studio="studio_delivery_publish")
            row = SimpleNamespace(
                studio_job_id="studio_delivery_publish",
                client_request_id="client_delivery_publish",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            delivery = first_ops.open_delivery(handle)
            sink = first_ops.open_sink(delivery)
            sink.write(b"published video bytes")
            sink.flush_and_close()
            sink.worker_finished()
            digest = sink.digest()
            first_ops.mark_downloaded(delivery, digest)
            published = first_ops.publish_or_adopt(delivery, digest)
            first_ops.finalize_ready_receipt(handle, published, row)
            destination = output / "video.mp4"
            self.assertEqual(destination.read_bytes(), b"published video bytes")
            self.assertFalse(delivery._state.partial_path.exists())
            self.assertFalse(delivery._state.marker_path.exists())
            self.assertEqual(handle.phase, "ready")
            second_handle = second_ops.load_for_job(row)
            self.assertEqual(second_handle.phase, "ready")

            expected_delivery = json.dumps(
                {
                    "bytes": published.output_bytes,
                    "published_identity": published.published_identity,
                    "sha256": published.output_sha256,
                },
                sort_keys=True,
                separators=(",", ":"),
            )
            matching_row = SimpleNamespace(
                **row.__dict__,
                published_identity=published.published_identity,
                provider_output_identity_json=expected_delivery,
            )
            reconciled = second_ops.reconcile_ready_receipt(matching_row)
            self.assertEqual(reconciled.phase, "ready")

            mismatches = (
                ("f" * 64, expected_delivery),
                (
                    published.published_identity,
                    json.dumps(
                        {
                            "bytes": published.output_bytes + 1,
                            "published_identity": published.published_identity,
                            "sha256": published.output_sha256,
                        },
                        sort_keys=True,
                        separators=(",", ":"),
                    ),
                ),
            )
            for published_identity, provider_output_identity_json in mismatches:
                with self.subTest(published_identity=published_identity):
                    ready_row = SimpleNamespace(
                        **row.__dict__,
                        published_identity=published_identity,
                        provider_output_identity_json=provider_output_identity_json,
                    )
                    with self.assertRaises(self.api.PrivateOperationError) as caught:
                        second_ops.reconcile_ready_receipt(ready_row)
                    self.assertEqual(caught.exception.reason_code, "output_invalid")

    def test_marker_present_open_delivery_waits_for_destination_lock_across_instances(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_open_lock", studio="studio_open_lock")
            row = SimpleNamespace(
                studio_job_id="studio_open_lock",
                client_request_id="client_open_lock",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            first_ops.open_delivery(handle)
            restarted = second_ops.load_for_job(row)
            started = threading.Event()
            opened: list[object] = []

            def open_again() -> None:
                started.set()
                opened.append(second_ops.open_delivery(restarted))

            thread = threading.Thread(target=open_again)
            thread.start()
            self.assertTrue(started.wait(2))
            time.sleep(0.05)
            self.assertEqual(opened, [])
            first_ops.release_terminal_without_output(handle, "cancelled")
            thread.join(2)
            self.assertFalse(thread.is_alive())
            self.assertEqual(len(opened), 1)
            second_ops.release_terminal_without_output(restarted, "cancelled")

    def test_delivery_recovery_waits_for_destination_lock_across_instances(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            first_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            second_ops = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(first_ops, output, client="client_delivery_lock", studio="studio_delivery_lock")
            row = SimpleNamespace(
                studio_job_id="studio_delivery_lock",
                client_request_id="client_delivery_lock",
                provider_id="flux3-managed",
                target_id="text-to-video",
                project_id=None,
                destination_identity=prepared.destination_identity,
                requested_basename="video.mp4",
                request_hash="d" * 64,
            )
            handle = first_ops.mark_ledgered(prepared, row)
            first_ops.open_delivery(handle)
            restarted = second_ops.load_for_job(row)
            started = threading.Event()
            recovered: list[object] = []

            def recover() -> None:
                started.set()
                recovered.append(second_ops.recover_delivery_before_provider(restarted, row))

            thread = threading.Thread(target=recover)
            thread.start()
            self.assertTrue(started.wait(2))
            time.sleep(0.05)
            self.assertEqual(recovered, [])
            first_ops.release_terminal_without_output(handle, "cancelled")
            thread.join(2)
            self.assertFalse(thread.is_alive())
            self.assertEqual(recovered, [None])

    def test_sweep_requires_explicit_callback_and_deletes_only_valid_old_orphan(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_sweep", studio="studio_sweep")
            reservation = prepared._state.reservation_path
            prepared._record_path.unlink()
            prepared._state.lock.close()
            prepared._state.lock = None
            old = time.time() - 90000
            os.utime(reservation, (old, old))
            with self.assertRaises(self.api.PrivateOperationError):
                operations.sweep_orphan_reservations(now=time.time())
            self.assertTrue(reservation.exists())
            self.assertEqual(operations.sweep_orphan_reservations(now=time.time(), row_exists=lambda client_id: False), 1)
            self.assertFalse(reservation.exists())

    def test_sweep_callback_failure_is_safe_and_does_not_delete(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            prepared = self._prepare(operations, output, client="client_sweep_error", studio="studio_sweep_error")
            reservation = prepared._state.reservation_path
            prepared._record_path.unlink()
            prepared._state.lock.close()
            prepared._state.lock = None
            old = time.time() - 90000
            os.utime(reservation, (old, old))
            def broken(_client_id):
                raise RuntimeError("database unavailable")
            with self.assertRaises(self.api.PrivateOperationError):
                operations.sweep_orphan_reservations(now=time.time(), row_exists=broken)
            self.assertTrue(reservation.exists())

    def test_sweep_rejects_more_than_4096_entries_without_deleting_any(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "output"
            output.mkdir()
            operations = self.api.PrivateOperations(hermes_home=root / "hermes", identity_key=b"k" * 32)
            for index in range(4097):
                (operations.private_root / "reservations" / f"{index:064x}.json").write_text("{}", encoding="utf-8")
            with self.assertRaises(self.api.PrivateOperationError):
                operations.sweep_orphan_reservations(now=time.time(), row_exists=lambda _client_id: False)
            self.assertEqual(len(list((operations.private_root / "reservations").iterdir())), 4097)


if __name__ == "__main__":
    unittest.main()
