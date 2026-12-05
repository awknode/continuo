from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE_NAME = "task2_contract_test_generation"


class UnhashableText(str):
    __hash__ = None


class StartsWithBomb(str):
    def startswith(self, *args, **kwargs):
        raise RuntimeError("startswith must not be called")


class StripBomb(str):
    def strip(self, *args, **kwargs):
        raise RuntimeError("strip must not be called")


class CasefoldBomb(str):
    def casefold(self):
        raise RuntimeError("casefold must not be called")


class HostileMapping(dict):
    def __init__(self, key, value=None):
        self._hostile_key = key
        self._hostile_value = value

    def __iter__(self):
        return iter((self._hostile_key,))

    def __len__(self):
        return 1

    def __getitem__(self, key):
        if key is self._hostile_key:
            return self._hostile_value
        raise KeyError(key)

    def items(self):
        return ((self._hostile_key, self._hostile_value),)


class MappingProtocolBomb(dict):
    def __init__(self, method, values):
        super().__init__(values)
        self._method = method

    def keys(self):
        if self._method == "keys":
            raise RuntimeError("hostile keys")
        return super().keys()

    def items(self):
        if self._method == "items":
            raise RuntimeError("hostile items")
        return super().items()

    def __iter__(self):
        if self._method == "iteration":
            raise RuntimeError("hostile iteration")
        return super().__iter__()

    def get(self, *args, **kwargs):
        if self._method == "get":
            raise RuntimeError("hostile get")
        return super().get(*args, **kwargs)

    def copy(self):
        if self._method == "copy":
            raise RuntimeError("hostile copy")
        return super().copy()


def _load_contract() -> ModuleType:
    root = repository_root()
    generation_dir = root / "backend" / "film-suite" / "dashboard" / "generation"
    init_path = generation_dir / "__init__.py"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME,
        init_path,
        submodule_search_locations=[str(generation_dir)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Could not load generation contracts from {init_path}")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    try:
        spec.loader.exec_module(package)
    except Exception:
        sys.modules.pop(_PACKAGE_NAME, None)
        raise
    return package


class GenerationContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = _load_contract()

    @classmethod
    def tearDownClass(cls) -> None:
        for name in list(sys.modules):
            if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
                sys.modules.pop(name, None)

    def test_project_id_is_additive_and_strict_without_changing_legacy_wire_bytes(self) -> None:
        request_kwargs = {
            "client_request_id": "client-1",
            "provider_id": "comfyui-local",
            "target_id": "minimax-h3-t2v",
            "args": {"prompt": "exact"},
            "save_to": "C:" + chr(92) + "renders" + chr(92) + "take.mp4",
            "approved_roots": ["C:" + chr(92) + "renders"],
        }
        legacy = self.contract.GenerationRequest(**request_kwargs)
        expected = (
            '{"schema":"studio.generation-request/1","client_request_id":"client-1",'
            '"provider_id":"comfyui-local","target_id":"minimax-h3-t2v",'
            '"args":{"prompt":"exact"},"save_to":"C:\\\\renders\\\\take.mp4",'
            '"approved_roots":["C:\\\\renders"]}'
        )
        self.assertEqual(legacy.to_json(), expected)
        self.assertNotIn("project_id", legacy.to_dict())

        project_id = "prj_" + "a" * 32
        project = self.contract.GenerationRequest(**request_kwargs, project_id=project_id)
        self.assertEqual(project.to_dict()["project_id"], project_id)
        self.assertNotEqual(project.to_json(), legacy.to_json())
        self.assertEqual(json.loads(project.to_json())["project_id"], project_id)
        self.assertNotEqual(
            project.to_json(),
            self.contract.GenerationRequest(**request_kwargs, project_id="prj_" + "b" * 32).to_json(),
        )

        class UnhashableText(str):
            __hash__ = None

        for invalid in ("prj_" + "A" * 32, "prj_" + "a" * 31, "prj_" + "a" * 33, 1, True, [], UnhashableText(project_id), StartsWithBomb(project_id)):
            with self.subTest(invalid=invalid):
                with self.assertRaises(ValueError) as context:
                    self.contract.GenerationRequest(**request_kwargs, project_id=invalid)
                self.assertEqual(str(context.exception), "project_id must be prj_<32 lowercase hex> or null")

    def test_durable_identity_is_path_private_and_project_independent(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        local_image = "C:" + chr(92) + "media" + chr(92) + "frame.png"
        local_root = "C:" + chr(92) + "media"
        base_args = {
            "prompt": "/artist-authored/prompt-looking-text",
            "aspect_ratio": "16:9",
            "duration": 5,
            "resolution": "720p",
            "generate_audio": False,
            "grounding": True,
            "seed": 7,
            "version": "latest",
            "keyframe_indices": [0, 24],
            "input_image": local_image,
            "input_images": ["https://example.test/remote.png", "/9j/" + "A" * 300],
            "input_video": "opaque-provider-id",
        }
        request = self.contract.GenerationRequest(
            client_request_id="client-1",
            provider_id="flux3-managed",
            target_id="flux3-video",
            args=base_args,
            save_to=local_root,
            approved_roots=[local_root],
            project_id="prj_" + "a" * 32,
        )
        durable = identity.build_durable_request_identity(request.to_dict(), key)
        payload = json.loads(durable.request_json)
        self.assertEqual(durable.request_hash, __import__("hashlib").sha256(durable.request_json.encode("utf-8")).hexdigest())
        self.assertNotIn(local_image, durable.request_json)
        self.assertNotIn(local_root, durable.request_json)
        expected_image = __import__("hmac").new(key, b"path\0" + local_image.encode("utf-8"), __import__("hashlib").sha256).hexdigest()
        expected_root = __import__("hmac").new(key, b"path\0" + local_root.encode("utf-8"), __import__("hashlib").sha256).hexdigest()
        self.assertEqual(payload["approved_roots"], [expected_root])
        self.assertEqual(payload["args"]["input_image"], expected_image)
        self.assertEqual(payload["args"]["input_images"], ["https://example.test/remote.png", "/9j/" + "A" * 300])
        self.assertEqual(payload["args"]["prompt"], base_args["prompt"])
        for forbidden in ("project_id", "save_to", "project_ref", "requested_basename", "destination", "manifest_path", "state_path"):
            self.assertNotIn(forbidden, payload)
            self.assertNotIn(forbidden, payload["args"])

        other_project = dict(request.to_dict())
        other_project["project_id"] = "prj_" + "b" * 32
        other = identity.build_durable_request_identity(other_project, key)
        self.assertEqual(durable.request_json, other.request_json)
        self.assertEqual(durable.request_hash, other.request_hash)

        text_request = dict(request.to_dict())
        text_request["args"] = dict(base_args)
        text_request["args"]["input_image"] = local_image
        text_request["args"]["input_video"] = local_image
        text_durable = identity.build_durable_request_identity(text_request, key, mode="text_to_video")
        text_args = json.loads(text_durable.request_json)["args"]
        self.assertNotIn("input_image", text_args)
        self.assertNotIn("input_images", text_args)
        self.assertNotIn("input_video", text_args)

        with self.assertRaises(ValueError):
            identity.build_durable_request_identity({**request.to_dict(), "args": {"prompt": "ok", "nested": {"bad": 1}}}, key)

    def test_identity_key_and_classifier_fail_closed_with_exact_managed_allowlist(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }
        for bad_key in (None, b"", b"K" * 31, b"K" * 33, "K" * 32, bytearray(b"K" * 32)):
            with self.subTest(bad_key=bad_key):
                with self.assertRaises(ValueError) as context:
                    identity.build_durable_request_identity(request, bad_key)
                self.assertIn("private_state_unavailable", str(context.exception))
                self.assertEqual(getattr(context.exception, "code", None), "private_state_unavailable")

        local_values = ("file://C:/x", "~", "~/x", "/x", "./x", "../x", ".\\x", "..\\x", "C:" + chr(92) + "x", "C:/x", "\\\\server\\share")
        remote_values = ("https://example.test/x", "http://example.test/x", "data:image/png;base64,abc", "opaque-id", "/9j/" + "A" * 300)
        for value in local_values:
            self.assertTrue(identity.looks_like_local_path(value), value)
        for value in remote_values:
            self.assertFalse(identity.looks_like_local_path(value), value)

        for bad_args in (
            {"prompt": "ok", "unknown": 1},
            {"prompt": "ok", "input_image": {"path": "x"}},
            {"prompt": "ok", "input_images": []},
            {"prompt": "ok", "input_images": ["x"] * 11},
            {"prompt": "ok", "input_images": ("x",)},
            {"prompt": "ok", "keyframe_indices": {"x": 1}},
            {"prompt": "ok", "nested": [1]},
        ):
            with self.subTest(bad_args=bad_args):
                with self.assertRaises(ValueError):
                    identity.build_durable_request_identity({**request, "args": bad_args}, b"K" * 32)

    def test_comfy_identity_is_h3_allowlisted_and_keeps_prompt_literal(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        args = {
            "prompt": "C:" + chr(92) + "looks-like-text.mp4",
            "duration_seconds": 5,
            "seed": 7,
            "aspect_ratio": "16:9",
            "megapixels": 1,
        }
        durable = identity.build_comfy_request_identity(
            {
                "client_request_id": "client-1",
                "provider_id": "comfyui-local",
                "target_id": "minimax-h3-t2v",
                "args": args,
            },
            b"K" * 32,
        )
        self.assertEqual(json.loads(durable.request_json)["args"]["prompt"], args["prompt"])
        with self.assertRaises(ValueError):
            identity.build_comfy_request_identity(
                {
                    "client_request_id": "client-1",
                    "provider_id": "comfyui-local",
                    "target_id": "minimax-h3-t2v",
                    "args": {**args, "input_image": "C:" + chr(92) + "secret.png"},
                },
                b"K" * 32,
            )
        with self.assertRaises(ValueError):
            identity.build_comfy_request_identity(
                {
                    "client_request_id": "client-1",
                    "provider_id": "comfyui-local",
                    "target_id": "minimax-h3-t2v",
                    "args": {**args, "nested": {"bad": 1}},
                },
                b"K" * 32,
            )

    def test_comfy_sampling_v2_identity_binds_four_values_and_keeps_v1_closed(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        request = {
            "client_request_id": "client-v2", "provider_id": "comfyui-local",
            "target_id": "minimax-h3-t2v-sampling-v2",
            "args": {"prompt": "literal", "duration_seconds": 5, "seed": 1,
                     "aspect_ratio": "16:9 (Widescreen)", "steps": 20,
                     "sampler_name": "res_multistep", "scheduler": "simple", "megapixels": 1.0},
        }
        base = identity.build_comfy_request_identity(request, b"K" * 32)
        # p13-vid VID-005: megapixels varies inside the one list (Draft 0.5); 1.5 is refused with the named code.
        with self.assertRaisesRegex(ValueError, "megapixels_not_offered"):
            identity.build_comfy_request_identity({**request, "args": {**request["args"], "megapixels": 1.5}}, b"K" * 32)
        for key, value in (("steps", 21), ("sampler_name", "euler"), ("scheduler", "beta"), ("megapixels", 0.5)):
            changed = {**request, "args": {**request["args"], key: value}}
            self.assertNotEqual(base.request_hash, identity.build_comfy_request_identity(changed, b"K" * 32).request_hash)
        for invalid in (True, 0, 101, 20.5):
            with self.subTest(steps=invalid), self.assertRaises(ValueError):
                identity.build_comfy_request_identity({**request, "args": {**request["args"], "steps": invalid}}, b"K" * 32)
        with self.assertRaises(ValueError):
            identity.build_comfy_request_identity({**request, "target_id": "minimax-h3-t2v"}, b"K" * 32)

    def test_sampling_v2_public_requested_keeps_megapixels(self) -> None:
        values = {"steps": 37, "sampler_name": "euler", "scheduler": "beta", "megapixels": 1.5}
        self.assertEqual(self.contract.contract._public_requested(values), values)
        for invalid in (True, float("nan"), float("inf"), 0.7):
            with self.subTest(megapixels=invalid), self.assertRaises(ValueError):
                self.contract.contract._public_requested({"megapixels": invalid})

    def test_reason_codes_add_only_persistable_v20_codes(self) -> None:
        reason_codes = self.contract.REASON_CODES
        messages = self.contract.PUBLIC_REASON_MESSAGES
        self.assertEqual(set(reason_codes), set(messages))
        self.assertEqual(messages["provider_refused"], "Provider refused the generation")
        self.assertEqual(messages["auth_required"], "Provider authentication is required")
        self.assertIn("submission_unknown", reason_codes)
        self.assertNotIn("submit_unknown", reason_codes)
        for route_only in ("private_state_unavailable", "project_scope_mismatch", "invalid_request"):
            if route_only != "invalid_request":
                self.assertNotIn(route_only, reason_codes)

    def test_public_job_projection_filters_hostile_record_fields(self) -> None:
        record = {
            "studio_job_id": "studio_abc",
            "provider_job_id": "provider_abc",
            "project_id": "prj_" + "a" * 32,
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "status": "ready",
            "reason_code": None,
            "created_at": 1.0,
            "updated_at": 2.0,
            "queued_at": 1.0,
            "running_at": 1.5,
            "completed_at": 2.0,
            "requested_basename": "shot.mp4",
            "saved_path": "C:" + chr(92) + "renders" + chr(92) + "shot.mp4",
            "publication_state": "published",
            "request": {"args": {"prompt": "literal", "input_image": "https://example.test/x"}},
            "request_json": "secret",
            "request_hash": "secret",
            "approved_roots": ["C:" + chr(92) + "renders"],
            "frozen_destination": "secret",
            "published_path": "secret",
            "project_ref": {"directory": "secret"},
            "private_record_path": "secret",
            "raw_extra": "must-not-escape",
        }
        projection = self.contract.contract.public_job_projection(record)
        self.assertEqual(projection["id"], "studio_abc")
        self.assertEqual(projection["row_contract"], 1)
        self.assertEqual(projection["project_id"], record["project_id"])
        self.assertEqual(projection["requested"]["prompt"], "literal")
        self.assertNotIn("saved_path", projection)
        self.assertNotIn("provider_job_id", projection)
        for forbidden in ("request_json", "request_hash", "approved_roots", "frozen_destination", "published_path", "project_ref", "private_record_path", "raw_extra"):
            self.assertNotIn(forbidden, projection)
        projection["requested"]["prompt"] = "changed"
        self.assertEqual(self.contract.contract.public_job_projection(record)["requested"]["prompt"], "literal")

    def test_identity_allowlists_reject_nonprimitive_mapping_keys_before_membership(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }

        with self.assertRaises(identity.IdentityError):
            identity.build_durable_request_identity(HostileMapping(UnhashableText("args"), {}), key)
        with self.assertRaises(identity.IdentityError):
            identity.build_durable_request_identity(
                {**request, "args": HostileMapping(UnhashableText("prompt"), "artist")}, key
            )
        comfy = {
            "client_request_id": "client-1",
            "provider_id": "comfyui-local",
            "target_id": "minimax-h3-t2v",
            "args": HostileMapping(UnhashableText("prompt"), "artist"),
        }
        with self.assertRaises(identity.IdentityError):
            identity.build_comfy_request_identity(comfy, key)

        ordinary = identity.build_durable_request_identity(request, key)
        self.assertEqual(json.loads(ordinary.request_json)["args"]["prompt"], "artist")

    def test_identity_text_boundaries_reject_overridden_string_methods(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }
        for hostile in (StripBomb("artist"), StartsWithBomb("C:\\secret")):
            with self.subTest(hostile=type(hostile).__name__):
                with self.assertRaises(identity.IdentityError):
                    identity.build_durable_request_identity({**request, "args": {"prompt": hostile}}, key)

    def test_identity_builders_bound_hostile_mapping_protocol_errors(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }

        cases = (
            (
                "keys",
                lambda: identity.build_durable_request_identity(
                    {**request, "args": MappingProtocolBomb("keys", {"prompt": "artist"})}, key
                ),
                "invalid_request: args mapping could not be read",
            ),
            (
                "items",
                lambda: identity.build_comfy_request_identity(
                    {
                        "client_request_id": "client-1",
                        "provider_id": "comfyui-local",
                        "target_id": "minimax-h3-t2v",
                        "args": MappingProtocolBomb("items", {"prompt": "artist"}),
                    },
                    key,
                ),
                "invalid_request: args mapping could not be read",
            ),
            (
                "iteration",
                lambda: identity.build_durable_request_identity(MappingProtocolBomb("iteration", request), key),
                "invalid_request: request mapping could not be read",
            ),
            (
                "get",
                lambda: identity.build_durable_request_identity(MappingProtocolBomb("get", request), key),
                "invalid_request: request mapping could not be read",
            ),
        )
        for method, action, expected_message in cases:
            with self.subTest(method=method):
                with self.assertRaises(identity.RequestIdentityError) as context:
                    action()
                self.assertEqual(type(context.exception), identity.RequestIdentityError)
                self.assertEqual(context.exception.code, "invalid_request")
                self.assertEqual(str(context.exception), expected_message)
                self.assertNotIn("hostile", str(context.exception))

        ordinary = identity.build_durable_request_identity(request, key)
        self.assertEqual(json.loads(ordinary.request_json)["args"]["prompt"], "artist")

    def test_durable_identity_direct_construction_enforces_canonical_hash_and_schema(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        durable = identity.build_durable_request_identity(
            {
                "client_request_id": "client-1",
                "provider_id": "flux3-managed",
                "target_id": "flux3-video",
                "args": {"prompt": "artist", "seed": 7},
                "approved_roots": [],
            },
            key,
        )
        payload = json.loads(durable.request_json)

        def assert_invalid(request_json, request_hash=None, request_payload=payload):
            if request_hash is None:
                request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()
            with self.assertRaises(identity.RequestIdentityError):
                identity.DurableRequestIdentity(request_json, request_hash, request_payload)

        assert_invalid("not-json")
        assert_invalid("[]")
        assert_invalid(" {" + durable.request_json[1:])
        duplicate = '{"schema":"studio.generation-request/1","schema":"studio.generation-request/1"}'
        assert_invalid(duplicate)
        assert_invalid(durable.request_json, "0" * 64)
        assert_invalid(durable.request_json, "A" * 64)

        oversized_payload = json.loads(durable.request_json)
        oversized_payload["args"]["prompt"] = "x" * identity.MAX_DURABLE_REQUEST_BYTES
        oversized_json = json.dumps(
            oversized_payload,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
            allow_nan=False,
        )
        assert_invalid(oversized_json)

        for forbidden in ("project_id", "save_to", "requested_basename", "project_ref", "destination", "publication_state"):
            with self.subTest(forbidden=forbidden):
                forbidden_payload = dict(payload)
                forbidden_payload[forbidden] = "secret"
                forbidden_json = json.dumps(
                    forbidden_payload,
                    ensure_ascii=False,
                    sort_keys=True,
                    separators=(",", ":"),
                    allow_nan=False,
                )
                assert_invalid(forbidden_json, request_payload=forbidden_payload)

        self.assertEqual(
            identity.DurableRequestIdentity(durable.request_json, durable.request_hash, payload).request_hash,
            durable.request_hash,
        )
        with self.assertRaises(TypeError):
            durable.payload["args"] = {}

    def test_status_normalization_is_bounded_and_cycle_safe_for_hostile_mappings(self) -> None:
        normalize_status = self.contract.normalize_status
        cyclic = {}
        cyclic["details"] = cyclic
        self.assertEqual(normalize_status("comfyui-local", cyclic), "failed")

        class RuntimeErrorMapping(dict):
            def get(self, *args, **kwargs):
                raise RuntimeError("hostile get")

        self.assertEqual(normalize_status("comfyui-local", RuntimeErrorMapping()), "failed")

        nested = "queued"
        for _ in range(128):
            nested = {"details": nested}
        self.assertEqual(normalize_status("comfyui-local", nested), "failed")

    def test_public_projection_is_finite_and_rejects_hostile_required_fields(self) -> None:
        base = {
            "studio_job_id": "studio_abc",
            "project_id": None,
            "provider_id": "comfyui-local",
            "target_id": "minimax-h3-t2v",
            "state": "queued",
            "requested_basename": "take.mp4",
        }
        projection = self.contract.contract.public_job_projection(base)
        self.assertEqual(
            set(projection),
            {"id", "row_contract", "project_id", "status", "provider_id", "target_id", "requested_basename"},
        )
        self.assertEqual(projection["status"], "queued")
        for field, value in (
            ("studio_job_id", StartsWithBomb("studio_abc")),
            ("provider_id", UnhashableText("comfyui-local")),
            ("target_id", StripBomb("minimax-h3-t2v")),
            ("requested_basename", "C:\\secret\\take.mp4"),
            ("row_contract", True),
        ):
            with self.subTest(field=field):
                with self.assertRaises(ValueError):
                    self.contract.contract.public_job_projection({**base, field: value})

        creative = {
            **base,
            "request": {
                "schema": "studio.generation-request/1",
                "args": {
                    "prompt": "literal",
                    "duration_seconds": 5,
                    "input_video": "C:\\secret\\source.mp4",
                    "approved_roots": ["C:\\secret"],
                },
            },
            "saved_path": "C:\\secret\\take.mp4",
            "published_path": "C:\\secret\\take.mp4",
            "frozen_destination": "C:\\secret",
        }
        public = self.contract.contract.public_job_projection(creative)
        self.assertEqual(public["requested"], {"prompt": "literal", "duration_seconds": 5})
        self.assertNotIn("saved_path", public)
        self.assertNotIn("published_path", public)
        self.assertNotIn("frozen_destination", public)

    def test_json_copy_rejects_unhashable_and_overridden_mapping_keys(self) -> None:
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                result=HostileMapping(UnhashableText("diagnostic"), "secret"),
            )
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                result=HostileMapping(CasefoldBomb("message"), "vendor prose"),
            )

    def test_static_health_public_checks_are_exact_and_path_free(self) -> None:
        complete = {name: True for name in self.contract.contract.STATIC_HEALTH_CHECKS}
        for state in self.contract.HEALTH_STATES:
            with self.subTest(state=state):
                health = self.contract.StaticHealth(
                    provider_id="comfyui-local",
                    target_id="minimax-h3-t2v",
                    state=state,
                    checks=complete,
                    reason_code=None if state == "ready_static" else "unknown",
                )
                self.assertEqual(set(health.to_dict()["checks"]), set(self.contract.contract.STATIC_HEALTH_CHECKS))

        with self.assertRaises(ValueError):
            self.contract.StaticHealth(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                state="unreachable",
                checks={**complete, "diagnostic_path": True},
            )
        with self.assertRaises(ValueError):
            self.contract.StaticHealth(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                state="unreachable",
                checks=HostileMapping(UnhashableText("reachable"), True),
            )

    def test_generation_request_round_trips_exact_unicode_prompt(self) -> None:
        prompt = '  Café — line one\r\nline {two} "literal"  '
        request = self.contract.GenerationRequest(
            client_request_id="client-1",
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            args={"prompt": prompt, "duration_seconds": 5},
            save_to=r"C:\renders\take.mp4",
            approved_roots=[r"C:\renders"],
        )

        payload = request.to_dict()
        self.assertEqual(payload["args"]["prompt"], prompt)
        self.assertEqual(json.loads(request.to_json())["args"]["prompt"], prompt)
        self.assertEqual(request.prompt, prompt)

    def test_generation_request_rejects_invalid_shape_without_rewriting_args(self) -> None:
        with self.assertRaises(ValueError):
            self.contract.GenerationRequest(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                args={"prompt": "ok"},
                approved_roots="not-a-list",
            )

        with self.assertRaises(ValueError):
            self.contract.GenerationRequest(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                args={"prompt": "ok", "bad": object()},
            )

    def test_provider_capabilities_explicitly_serializes_public_fields(self) -> None:
        capabilities = self.contract.ProviderCapabilities(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            label="MiniMax H3 · Text to Video",
            input_kind="text_to_video",
            controls=[{"id": "prompt", "kind": "textarea", "required": True}],
            output={"kind": "video", "fps": 24},
            admission={"max_active_studio_jobs": 1},
            health_policy="static_only",
        )

        self.assertEqual(
            capabilities.to_dict(),
            {
                "provider_id": "comfyui-local",
                "target_id": "minimax-h3-t2v",
                "label": "MiniMax H3 · Text to Video",
                "input_kind": "text_to_video",
                "controls": [{"id": "prompt", "kind": "textarea", "required": True}],
                "output": {"kind": "video", "fps": 24},
                "admission": {"max_active_studio_jobs": 1},
                "endpoint_label": None,
                "health_policy": "static_only",
                "targets": [],
            },
        )

    def test_provider_capabilities_require_object_elements_for_controls_and_targets(self) -> None:
        for field_name, invalid_value in (("controls", ["prompt"]), ("targets", ["minimax-h3-t2v"]), ("controls", [1])):
            with self.subTest(field_name=field_name, invalid_value=invalid_value):
                with self.assertRaises(ValueError):
                    self.contract.ProviderCapabilities(
                        provider_id="comfyui-local",
                        **{field_name: invalid_value},
                    )

        with self.assertRaises(ValueError):
            self.contract.ProviderCapabilities(
                provider_id="comfyui-local",
                targets=[{"id": "minimax-h3-t2v", "meta": object()}],
            )

    def test_legacy_flux_statuses_normalize(self) -> None:
        normalize_status = self.contract.normalize_status
        cases = {
            "Generating": "running",
            "Ready": "ready",
            "Error": "failed",
            "Request Moderated": "moderated",
            "Content Moderated": "moderated",
            "Cancelled": "cancelled",
        }
        for raw, expected in cases.items():
            with self.subTest(raw=raw):
                self.assertEqual(normalize_status("flux3-managed", raw), expected)

    def test_comfy_statuses_normalize_and_error_wins_over_completed(self) -> None:
        normalize_status = self.contract.normalize_status
        cases = [
            ("pending", "queued"),
            ("queued", "queued"),
            ("running", "running"),
            ("executing", "running"),
            ("completed", "ready"),
            ("success", "ready"),
            ("interrupted", "cancelled"),
            ("error", "failed"),
            ({"status_str": "error", "completed": True}, "failed"),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_status("comfyui-local", raw), expected)

    def test_unknown_status_is_safe_and_does_not_echo_vendor_text(self) -> None:
        raw = "VENDOR INTERNAL STACK TRACE: do not expose"
        normalized = self.contract.normalize_status("comfyui-local", raw)
        self.assertEqual(normalized, "failed")
        self.assertNotIn("VENDOR", normalized)
        self.assertNotIn("STACK", normalized)

    def test_public_reason_uses_only_finite_allowlist(self) -> None:
        reason_codes = self.contract.REASON_CODES
        public_reason = self.contract.public_reason
        self.assertTrue(
            {
                "unreachable",
                "unverified_runtime",
                "missing_node",
                "incompatible_node_schema",
                "missing_model",
                "workflow_drift",
                "invalid_request",
                "provider_busy",
                "rate_limited",
                "submission_unknown",
                "job_lost",
                "execution_failed",
                "output_missing",
                "output_invalid",
                "save_failed",
                "moderated",
                "cancelled",
                "unknown",
            }.issubset(reason_codes)
        )
        allowed_messages = self.contract.PUBLIC_REASON_MESSAGES.values()
        for code in reason_codes:
            with self.subTest(code=code):
                self.assertIn(public_reason(code), allowed_messages)
        self.assertEqual(public_reason("backend stack trace: secret"), public_reason("unknown"))
        self.assertEqual(public_reason(None), public_reason("unknown"))

    def test_provider_receipt_separates_public_payload_from_diagnostic_detail(self) -> None:
        diagnostic = "ComfyUI traceback: node 92 failed with vendor-only prose"
        receipt = self.contract.ProviderReceipt(
            id="studio:job-1",
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            provider_job_id="comfy-job-1",
            status="completed",
            result={"saved": True},
            saved_bytes=123,
            requested={"prompt": " exact ", "duration_seconds": 5},
            effective={"fps": 24, "frames": 124},
            reason_code="execution_failed",
            retry_after=2.5,
            diagnostic_detail=diagnostic,
        )

        public_payload = receipt.to_dict()
        encoded_public = receipt.to_json()
        self.assertEqual(public_payload["details"]["provider_id"], "comfyui-local")
        self.assertEqual(public_payload["details"]["target_id"], "minimax-h3-t2v")
        self.assertEqual(public_payload["details"]["provider_job_id"], "comfy-job-1")
        self.assertEqual(public_payload["details"]["status"], "ready")
        self.assertIsNone(public_payload["details"]["saved_path"])
        self.assertEqual(public_payload["details"]["effective"]["frames"], 124)
        self.assertEqual(public_payload["reason_code"], "execution_failed")
        self.assertEqual(public_payload["retry_after"], 2.5)
        self.assertNotIn("diagnostic", public_payload)
        self.assertNotIn(diagnostic, encoded_public)

        backend_payload = receipt.to_backend_dict()
        self.assertEqual(backend_payload["diagnostic_detail"], diagnostic)
        self.assertEqual(backend_payload["public"], public_payload)

    def test_static_health_validates_state_and_hides_diagnostics_from_public_serialization(self) -> None:
        health = self.contract.StaticHealth(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            state="ready_static",
            checks={
                "reachable": True,
                "runtime_version": True,
                "required_classes": True,
                "input_schema": True,
                "required_models": True,
                "workflow_integrity": True,
            },
            inference_tested=False,
            diagnostic_detail="raw version comparison details",
        )

        self.assertEqual(health.to_dict()["state"], "ready_static")
        self.assertFalse(health.to_dict()["inference_tested"])
        self.assertNotIn("diagnostic_detail", health.to_dict())
        with self.assertRaises(ValueError):
            self.contract.StaticHealth(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                state="healthy",
            )

    def test_static_health_requires_complete_true_static_checks_and_never_claims_inference(self) -> None:
        complete_checks = {
            "reachable": True,
            "runtime_version": True,
            "required_classes": True,
            "input_schema": True,
            "required_models": True,
            "workflow_integrity": True,
        }
        health = self.contract.StaticHealth(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            state="ready_static",
            checks=complete_checks,
            inference_tested=False,
        )
        self.assertEqual(health.to_dict()["checks"], complete_checks)
        self.assertFalse(health.to_dict()["inference_tested"])

        for invalid_checks in (
            {key: value for key, value in complete_checks.items() if key != "input_schema"},
            {**complete_checks, "workflow_integrity": False},
        ):
            with self.subTest(invalid_checks=invalid_checks):
                with self.assertRaises(ValueError):
                    self.contract.StaticHealth(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        state="ready_static",
                        checks=invalid_checks,
                        inference_tested=False,
                    )

        with self.assertRaises(ValueError):
            self.contract.StaticHealth(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                state="ready_static",
                checks=complete_checks,
                inference_tested=True,
            )
        with self.assertRaises(ValueError):
            self.contract.StaticHealth(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                state="unreachable",
                inference_tested=True,
            )

        for state in self.contract.HEALTH_STATES - {"ready_static"}:
            with self.subTest(state=state):
                other = self.contract.StaticHealth(
                    provider_id="comfyui-local",
                    target_id="minimax-h3-t2v",
                    state=state,
                    inference_tested=False,
                )
                self.assertFalse(other.to_dict()["inference_tested"])

    def test_static_health_ready_rejects_any_reason_but_non_ready_reasons_normalize_safely(self) -> None:
        complete_checks = {
            "reachable": True,
            "runtime_version": True,
            "required_classes": True,
            "input_schema": True,
            "required_models": True,
            "workflow_integrity": True,
        }
        for reason_code in ("execution_failed", "failure", "backend prose: secret"):
            with self.subTest(reason_code=reason_code):
                with self.assertRaises(ValueError):
                    self.contract.StaticHealth(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        state="ready_static",
                        checks=complete_checks,
                        reason_code=reason_code,
                    )

        for state in self.contract.HEALTH_STATES - {"ready_static"}:
            with self.subTest(state=state):
                health = self.contract.StaticHealth(
                    provider_id="comfyui-local",
                    target_id="minimax-h3-t2v",
                    state=state,
                    reason_code="backend prose: secret",
                )
                self.assertEqual(health.to_dict()["reason_code"], "unknown")

    def test_status_errors_and_negated_values_do_not_use_substring_matches(self) -> None:
        normalize_status = self.contract.normalize_status
        cases = [
            ({"status_str": "completed", "error": True}, "failed"),
            ({"status": "success", "failure": True}, "failed"),
            ({"status_str": "error", "completed": True}, "failed"),
            ("incomplete", "failed"),
            ("not ready", "failed"),
            ("not failed", "failed"),
        ]
        for raw, expected in cases:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_status("comfyui-local", raw), expected)

    def test_nested_contract_data_is_immutable_and_serialization_isolated(self) -> None:
        controls = [{"id": "prompt", "kind": "select", "options": ["literal"]}]
        args = {"prompt": "  exact\r\ntext  ", "nested": {"values": [1]}}
        result = {"artifact": {"labels": ["source"]}}
        requested = {"keyframe_indices": [0, 24]}
        effective = {"frames": 124}
        diagnostic = {"trace": {"lines": ["private"]}}
        complete_checks = {
            "reachable": True,
            "runtime_version": True,
            "required_classes": True,
            "input_schema": True,
            "required_models": True,
            "workflow_integrity": True,
        }

        capabilities = self.contract.ProviderCapabilities(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            controls=controls,
        )
        request = self.contract.GenerationRequest(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            args=args,
            approved_roots=[r"C:\\renders"],
        )
        receipt = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            result=result,
            requested=requested,
            effective=effective,
            diagnostic_detail=diagnostic,
        )
        health = self.contract.StaticHealth(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            state="ready_static",
            checks=complete_checks,
            diagnostic_detail=diagnostic,
        )

        controls[0]["options"].append("external")
        args["nested"]["values"].append(2)
        result["artifact"]["labels"].append("external")
        requested["keyframe_indices"].append(48)
        effective["frames"] = 125
        diagnostic["trace"]["lines"].append("external")
        self.assertEqual(capabilities.to_dict()["controls"][0]["options"], ["literal"])
        self.assertEqual(request.to_dict()["args"]["nested"]["values"], [1])
        self.assertEqual(receipt.to_dict()["result"]["artifact"]["labels"], ["source"])
        self.assertEqual(receipt.to_dict()["details"]["requested"]["keyframe_indices"], [0, 24])
        self.assertEqual(receipt.to_dict()["details"]["effective"]["frames"], 124)
        self.assertEqual(health.to_backend_dict()["diagnostic_detail"]["trace"]["lines"], ["private"])

        for exposed in (
            capabilities.controls[0]["options"],
            request.args["nested"]["values"],
            receipt.result["artifact"]["labels"],
            receipt.requested["keyframe_indices"],
            receipt.effective,
            health.diagnostic_detail["trace"]["lines"],
        ):
            try:
                exposed.append("internal")
            except (AttributeError, TypeError):
                pass

        self.assertEqual(capabilities.to_dict()["controls"][0]["options"], ["literal"])
        self.assertEqual(request.to_dict()["args"]["nested"]["values"], [1])
        self.assertEqual(receipt.to_dict()["result"]["artifact"]["labels"], ["source"])
        self.assertEqual(receipt.to_dict()["details"]["requested"]["keyframe_indices"], [0, 24])
        self.assertEqual(receipt.to_dict()["details"]["effective"]["frames"], 124)
        self.assertEqual(health.to_backend_dict()["diagnostic_detail"]["trace"]["lines"], ["private"])

        public_copy = receipt.to_dict()
        public_copy["result"]["artifact"]["labels"].append("returned-copy")
        self.assertEqual(receipt.to_dict()["result"]["artifact"]["labels"], ["source"])

    def test_provider_receipt_rejects_diagnostic_shaped_keys_in_public_fields(self) -> None:
        private_keys = {
            "diagnostic",
            "diagnostic_detail",
            "raw",
            "raw_status",
            "raw_detail",
            "vendor",
            "backend",
            "traceback",
            "stack",
            "exception",
            "node_errors",
            "errors",
        }
        for field_name in ("result", "requested", "effective"):
            for private_key in private_keys:
                with self.subTest(field_name=field_name, private_key=private_key):
                    with self.assertRaises(ValueError):
                        self.contract.ProviderReceipt(
                            provider_id="comfyui-local",
                            target_id="minimax-h3-t2v",
                            **{field_name: {"nested": {private_key: "secret"}}},
                        )

    def test_provider_receipt_rejects_prose_diagnostic_keys_recursively_but_keeps_prompts(self) -> None:
        prose_keys = {
            "message",
            "detail",
            "details",
            "status_message",
            "provider_message",
            "provider_detail",
            "raw_message",
            "error",
            "failure",
            "reason",
            "log",
            "logs",
            "status_str",
        }
        for field_name in ("result", "requested", "effective"):
            for diagnostic_key in prose_keys:
                with self.subTest(field_name=field_name, diagnostic_key=diagnostic_key):
                    with self.assertRaises(ValueError):
                        self.contract.ProviderReceipt(
                            provider_id="comfyui-local",
                            target_id="minimax-h3-t2v",
                            **{field_name: {"nested": {diagnostic_key: "vendor prose"}}},
                        )

        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                result={"message": "vendor prose"},
            )

        prompt = "Artist-authored prose: a quiet room, then a sudden bright flash."
        request = self.contract.GenerationRequest(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            args={"prompt": prompt},
        )
        receipt = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            requested={"prompt": prompt},
            diagnostic_detail={"message": "vendor prose"},
        )
        self.assertEqual(request.prompt, prompt)
        self.assertEqual(receipt.requested["prompt"], prompt)
        self.assertEqual(receipt.to_dict()["details"]["requested"]["prompt"], prompt)
        self.assertNotIn("message", receipt.to_dict())
        self.assertEqual(receipt.to_backend_dict()["diagnostic_detail"]["message"], "vendor prose")

    def test_json_validation_rejects_nested_non_string_keys_and_nonfinite_numbers(self) -> None:
        with self.assertRaises(ValueError):
            self.contract.GenerationRequest(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                args={"prompt": "ok", "nested": {1: "must not be coerced"}},
            )
        for field_name in ("result", "requested", "effective"):
            with self.subTest(field_name=field_name):
                with self.assertRaises(ValueError):
                    self.contract.ProviderReceipt(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        **{field_name: {"nested": {1: "must not be coerced"}}},
                    )
                for number in (float("nan"), float("inf"), float("-inf")):
                    with self.subTest(number=number):
                        with self.assertRaises(ValueError):
                            self.contract.ProviderReceipt(
                                provider_id="comfyui-local",
                                target_id="minimax-h3-t2v",
                                **{field_name: {"nested": {"number": number}}},
                            )

    def test_retry_after_huge_integer_raises_value_error(self) -> None:
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                retry_after=10**10000,
            )

    def test_durable_payload_has_exact_required_self_schema_and_bounded_ids(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        request = {
            "schema": "studio.generation-request/1",
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "text-to-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }
        durable = identity.build_durable_request_identity(request, key)
        payload = json.loads(durable.request_json)
        self.assertEqual(
            set(payload),
            {"schema", "client_request_id", "provider_id", "target_id", "args", "approved_roots"},
        )
        self.assertEqual(payload["approved_roots"], [])

        def assert_direct_invalid(candidate: dict[str, object]) -> None:
            request_json = json.dumps(candidate, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
            request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()
            with self.assertRaises(identity.RequestIdentityError):
                identity.DurableRequestIdentity(request_json, request_hash, candidate)

        missing_roots = dict(payload)
        missing_roots.pop("approved_roots")
        assert_direct_invalid(missing_roots)
        for invalid_client_id in ("", " client-1", "client-1 ", "x" * 257, None, True):
            with self.subTest(invalid_client_id=invalid_client_id):
                invalid_payload = dict(payload)
                invalid_payload["client_request_id"] = invalid_client_id
                assert_direct_invalid(invalid_payload)
        for field_name in ("provider_id", "target_id"):
            for invalid_value in ("", " " + payload[field_name], payload[field_name] + " ", "x" * 257, True):
                with self.subTest(field_name=field_name, invalid_value=invalid_value):
                    invalid_payload = dict(payload)
                    invalid_payload[field_name] = invalid_value
                    assert_direct_invalid(invalid_payload)

        comfy = identity.build_comfy_request_identity(
            {
                "client_request_id": "client-1",
                "provider_id": "comfyui-local",
                "target_id": "minimax-h3-t2v",
                "args": {"prompt": "literal"},
            },
            key,
        )
        self.assertEqual(set(json.loads(comfy.request_json)), set(payload))
        self.assertEqual(json.loads(comfy.request_json)["approved_roots"], [])

    def test_provider_capabilities_reject_unknown_nested_private_schema_fields(self) -> None:
        valid_control = {
            "id": "prompt",
            "kind": "textarea",
            "required": True,
            "prompt_policy": "literal",
        }
        valid_target = {
            "id": "minimax-h3-t2v",
            "label": "MiniMax H3",
            "input_kind": "text_to_video",
            "controls": [valid_control],
            "output": {"kind": "video", "resolution": "720p", "audio": "optional", "fps": 24},
            "admission": {"max_active_studio_jobs": 1, "min_submit_interval_seconds": 0},
            "health_policy": "static_only",
        }
        for field_name, value in (
            ("output", {"kind": "video", "workflow_path": "C:\\secret\\workflow.json"}),
            ("output", {"kind": "video", "download_url": "https://secret.invalid/workflow"}),
            ("admission", {"max_active_studio_jobs": 1, "node_id": "92"}),
            ("controls", [{**valid_control, "json_pointer": "/prompt"}]),
            ("controls", [{**valid_control, "options": [{"path": "C:\\secret"}]}]),
            ("targets", [{**valid_target, "workflow_path": "C:\\secret\\workflow.json"}]),
            ("targets", [{**valid_target, "output": {"kind": "video", "model_path": "C:\\secret\\model.safetensors"}}]),
        ):
            with self.subTest(field_name=field_name, value=value):
                with self.assertRaises(ValueError):
                    self.contract.ProviderCapabilities(provider_id="comfyui-local", **{field_name: value})

        capabilities = self.contract.ProviderCapabilities(
            provider_id="comfyui-local",
            label="ComfyUI Local",
            endpoint_label="127.0.0.1:8188",
            health_policy="static_only",
            targets=[valid_target],
        )
        self.assertEqual(capabilities.to_dict()["endpoint_label"], "127.0.0.1:8188")
        self.assertEqual(
            capabilities.to_dict()["targets"][0]["controls"][0]["prompt_policy"],
            "literal",
        )

    def test_provider_receipt_rejects_path_private_requested_and_result_fields_recursively(self) -> None:
        private_keys = (
            "save_to",
            "approved_roots",
            "input_image",
            "input_images",
            "input_video",
            "workflow_path",
            "node_id",
            "json_pointer",
            "download_url",
            "model_path",
            "destination",
            "project_ref",
            "private_record_path",
            "raw_error",
        )
        for field_name in ("requested", "result", "effective"):
            for private_key in private_keys:
                with self.subTest(field_name=field_name, private_key=private_key):
                    with self.assertRaises(ValueError):
                        self.contract.ProviderReceipt(
                            provider_id="comfyui-local",
                            target_id="minimax-h3-t2v",
                            **{field_name: {"nested": {private_key: "secret"}}},
                        )

        prompt = r"C:\artist-authored\text that is intentionally literal"
        receipt = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            requested={"prompt": prompt, "duration_seconds": 5},
            diagnostic_detail={"workflow_path": r"C:\backend\private.json"},
        )
        self.assertEqual(receipt.to_dict()["details"]["requested"]["prompt"], prompt)
        self.assertEqual(receipt.to_backend_dict()["diagnostic_detail"]["workflow_path"], r"C:\backend\private.json")

    def test_recursive_public_validation_rejects_cycles_deep_values_nonfinite_and_ordinary_words_survive(self) -> None:
        cyclic: dict[str, object] = {}
        cyclic["nested"] = cyclic
        for field_name in ("result", "requested", "effective"):
            with self.subTest(field_name=field_name):
                with self.assertRaises(ValueError):
                    self.contract.ProviderReceipt(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        **{field_name: cyclic},
                    )

        deep: object = "ok"
        for _ in range(128):
            deep = {"nested": deep}
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                result=deep,
            )
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                result={"nested": {"value": float("inf")}},
            )
        receipt = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            result={"description": "workflow node download details are ordinary words"},
        )
        self.assertIn("description", receipt.to_dict()["result"])

    def test_capabilities_use_strict_path_free_public_text_and_health_policy(self) -> None:
        class EmptyLabelSubclass(str):
            pass

        for label in (0, [], EmptyLabelSubclass(""), StartsWithBomb("ComfyUI")):
            with self.subTest(label=label):
                with self.assertRaises(ValueError):
                    self.contract.ProviderCapabilities(provider_id="comfyui-local", label=label)

        valid = self.contract.ProviderCapabilities(
            provider_id="studio:provider-v1",
            target_id="studio_target-v1",
            label="ComfyUI Local",
            endpoint_label="127.0.0.1:8188",
            health_policy="static_only",
        )
        self.assertEqual(valid.to_dict()["provider_id"], "studio:provider-v1")
        for field_name in ("provider_id", "target_id"):
            for bad in ("C:\\secret", "/secret", "https://example.test", " file-id", "file-id ", "file:\\secret", "id\x00suffix"):
                with self.subTest(field_name=field_name, bad=bad):
                    with self.assertRaises(ValueError):
                        kwargs = {"provider_id": "comfyui-local", field_name: bad}
                        self.contract.ProviderCapabilities(**kwargs)
        for bad_endpoint in ("C:\\secret", "/secret", "https://127.0.0.1:8188", " 127.0.0.1:8188", "127.0.0.1:8188 ", "file://secret"):
            with self.subTest(bad_endpoint=bad_endpoint):
                with self.assertRaises(ValueError):
                    self.contract.ProviderCapabilities(provider_id="comfyui-local", endpoint_label=bad_endpoint)
        with self.assertRaises(ValueError):
            self.contract.ProviderCapabilities(provider_id="comfyui-local", health_policy="runtime")

    def test_provider_receipt_strictly_allowlists_public_values_and_never_accepts_paths(self) -> None:
        for field_name, value in (
            ("provider_id", "C:\\secret"),
            ("provider_id", "https://provider.invalid"),
            ("target_id", "/private/target"),
            ("target_id", " target-id"),
        ):
            with self.subTest(field_name=field_name, value=value):
                with self.assertRaises(ValueError):
                    kwargs = {"provider_id": "comfyui-local", "target_id": "target-id"}
                    kwargs[field_name] = value
                    self.contract.ProviderReceipt(**kwargs)

        for requested in (
            {"prompt": "ok", "duration": {"values": [5]}},
            {"prompt": "ok", "duration_seconds": {"value": 5}},
            {"prompt": 0},
            {"prompt": "ok", "unknown": "value"},
        ):
            with self.subTest(requested=requested):
                with self.assertRaises(ValueError):
                    self.contract.ProviderReceipt(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        requested=requested,
                    )

        receipt = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            result={"saved": True, "artifact": {"labels": ["source"]}, "description": "public result"},
            effective={"fps": 24, "frames": 124, "duration_seconds": 5.1666666667},
            requested={"prompt": "ok", "keyframe_indices": [0, 24]},
        )
        self.assertEqual(receipt.to_dict()["result"]["saved"], True)
        self.assertEqual(receipt.to_dict()["details"]["effective"]["frames"], 124)
        for field_name in ("result", "effective"):
            for value in (
                {"unknown": "value"},
                {"secret_path": "C:\\private\\out.mp4"},
                {"workflow_path": "C:\\private\\workflow.json"},
                {"nested": {"publication_path": "C:\\private\\out.mp4"}},
            ):
                with self.subTest(field_name=field_name, value=value):
                    with self.assertRaises(ValueError):
                        self.contract.ProviderReceipt(
                            provider_id="comfyui-local",
                            target_id="minimax-h3-t2v",
                            **{field_name: value},
                        )
        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id="comfyui-local",
                target_id="minimax-h3-t2v",
                saved_path="C:\\private\\out.mp4",
            )

    def test_public_projection_and_static_health_reject_path_like_ids(self) -> None:
        base = {
            "studio_job_id": "studio:job-1",
            "project_id": None,
            "provider_id": "comfyui-local",
            "target_id": "minimax-h3-t2v",
            "status": "queued",
            "requested_basename": "take.mp4",
        }
        for field_name in ("studio_job_id", "provider_id", "target_id"):
            for bad in ("C:\\secret", "/secret", "https://example.test", " id", "id "):
                with self.subTest(field_name=field_name, bad=bad):
                    with self.assertRaises(ValueError):
                        self.contract.contract.public_job_projection({**base, field_name: bad})
        for field_name in ("provider_id", "target_id"):
            for bad in ("C:\\secret", "/secret", "https://example.test", " id", "id "):
                with self.subTest(field_name=field_name, bad=bad):
                    with self.assertRaises(ValueError):
                        self.contract.StaticHealth(
                            provider_id=bad if field_name == "provider_id" else "comfyui-local",
                            target_id=bad if field_name == "target_id" else "minimax-h3-t2v",
                            state="unreachable",
                        )

    def test_durable_identity_rejects_mapping_mode_but_explicit_mode_controls_projection(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "flux3-video",
            "args": {"prompt": "artist", "input_image": "C:\\private\\frame.png"},
            "approved_roots": [],
        }
        with self.assertRaises(ValueError):
            identity.build_durable_request_identity({**request, "mode": "text_to_video"}, b"K" * 32)
        durable = identity.build_durable_request_identity(request, b"K" * 32, mode="text_to_video")
        self.assertNotIn("input_image", json.loads(durable.request_json)["args"])

    def test_managed_mode_allowlist_and_media_shapes_are_validated_before_filtering(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        request = {
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "text-to-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }
        valid_media = {
            "prompt": "artist",
            "input_image": r"C:\\media\\frame.png",
            "input_images": ["https://example.test/remote.png", r"/tmp/other.png"],
            "input_video": "data:video/mp4;base64,opaque",
        }
        valid_modes = (None, "text_to_video", "image_to_video", "keyframes_to_video", "video_continuation")
        for mode in valid_modes:
            with self.subTest(mode=mode):
                payload = dict(request)
                payload["args"] = valid_media
                durable = identity.build_durable_request_identity(payload, key, mode=mode)
                args = json.loads(durable.request_json)["args"]
                if mode == "text_to_video":
                    self.assertNotIn("input_image", args)
                    self.assertNotIn("input_images", args)
                    self.assertNotIn("input_video", args)
                else:
                    self.assertEqual(len(args["input_image"]), 64)
                    self.assertEqual(args["input_images"][0], valid_media["input_images"][0])
                    self.assertEqual(len(args["input_images"][1]), 64)
                    self.assertEqual(args["input_video"], valid_media["input_video"])

        for mode in ("unsupported", "text-to-video", 1, True):
            with self.subTest(invalid_mode=mode):
                with self.assertRaises(identity.RequestIdentityError) as caught:
                    identity.build_durable_request_identity(request, key, mode=mode)
                self.assertEqual(caught.exception.code, "invalid_request")

        class ListSubclass(list):
            pass

        invalid_media = (
            {"input_image": {"path": "C:\\secret"}},
            {"input_video": ["C:\\secret"]},
            {"input_images": {}},
            {"input_images": ()},
            {"input_images": []},
            {"input_images": ["C:\\secret"] * 11},
            {"input_images": ["ok", {"path": "C:\\secret"}]},
            {"input_images": ListSubclass(["ok"])},
        )
        for mode in valid_modes:
            for media in invalid_media:
                with self.subTest(mode=mode, media=media):
                    payload = dict(request)
                    payload["args"] = {"prompt": "artist", **media}
                    with self.assertRaises(identity.RequestIdentityError):
                        identity.build_durable_request_identity(payload, key, mode=mode)

    def test_direct_durable_media_validation_rejects_raw_local_values(self) -> None:
        identity = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        key = b"K" * 32
        base = {
            "schema": "studio.generation-request/1",
            "client_request_id": "client-1",
            "provider_id": "flux3-managed",
            "target_id": "image-to-video",
            "args": {"prompt": "artist"},
            "approved_roots": [],
        }

        def assert_direct(candidate: dict[str, object], valid: bool) -> None:
            request_json = json.dumps(candidate, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            request_hash = __import__("hashlib").sha256(request_json.encode("utf-8")).hexdigest()
            if valid:
                identity.DurableRequestIdentity(request_json, request_hash, candidate)
            else:
                with self.assertRaises(identity.RequestIdentityError):
                    identity.DurableRequestIdentity(request_json, request_hash, candidate)

        for field_name, values in (
            ("input_image", (r"C:\\secret\\frame.png", "/tmp/frame.png", "../frame.png", "file://C:/frame.png")),
            ("input_video", (r"C:\\secret\\clip.mp4", "/tmp/clip.mp4", "../clip.mp4", "file:///clip.mp4")),
            ("input_images", ([r"C:\\secret\\frame.png"], ["/tmp/frame.png"], ["../frame.png"], ["file://frame.png"])),
        ):
            for value in values:
                with self.subTest(field_name=field_name, value=value):
                    candidate = json.loads(json.dumps(base))
                    candidate["args"][field_name] = value
                    assert_direct(candidate, valid=False)

        for field_name, value in (
            ("input_image", "https://example.test/frame.png"),
            ("input_video", "data:video/mp4;base64,opaque"),
            ("input_images", ["https://example.test/frame.png", "/9j/" + "A" * 300, "opaque-id"]),
            ("input_image", "a" * 64),
        ):
            with self.subTest(field_name=field_name, value=value):
                candidate = json.loads(json.dumps(base))
                candidate["args"][field_name] = value
                assert_direct(candidate, valid=True)

    def test_public_result_text_is_bounded_path_free_and_recursively_allowlisted(self) -> None:
        valid = self.contract.ProviderReceipt(
            provider_id="comfyui-local",
            target_id="minimax-h3-t2v",
            result={"description": "workflow node details", "artifact": {"labels": ["source", "ordinary words"]}},
        )
        self.assertEqual(valid.to_dict()["result"]["description"], "workflow node details")
        self.assertEqual(valid.to_dict()["result"]["artifact"]["labels"], ["source", "ordinary words"])

        bad_values = (
            r"C:\\private\\output.mp4",
            "/tmp/output.mp4",
            "https://example.test/output.mp4",
            "file://output.mp4",
            "data:text/plain,secret",
            "-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----",
            "public\x00text",
            "x" * 257,
            StartsWithBomb("ordinary"),
        )
        for value in bad_values:
            for result in ({"description": value}, {"artifact": {"labels": [value]}}):
                with self.subTest(result=result):
                    with self.assertRaises(ValueError):
                        self.contract.ProviderReceipt(
                            provider_id="comfyui-local",
                            target_id="minimax-h3-t2v",
                            result=result,
                        )

    def test_requested_values_use_exact_generation_catalog_bounds(self) -> None:
        valid_aspects = (
            "auto",
            "21:9",
            "16:9",
            "4:3",
            "1:1",
            "3:4",
            "9:16",
            "9:21",
            "21:9 (Ultrawide)",
            "16:9 (Widescreen)",
            "4:3 (Standard)",
            "1:1 (Square)",
            "3:4 (Portrait Standard)",
            "9:16 (Portrait Widescreen)",
        )
        valid_values = (
            {"duration": 5},
            {"duration": 20},
            {"duration_seconds": 4},
            {"duration_seconds": 15},
            *({"aspect_ratio": value} for value in valid_aspects),
            {"resolution": "720p"},
            {"version": "latest"},
            {"version": "v2:beta"},
        )
        for values in valid_values:
            with self.subTest(values=values):
                receipt = self.contract.ProviderReceipt(
                    provider_id="comfyui-local",
                    target_id="minimax-h3-t2v",
                    requested={"prompt": "artist", **values},
                )
                self.assertEqual(receipt.to_dict()["details"]["requested"], {"prompt": "artist", **values})

        invalid_values = (
            {"duration": value}
            for value in (True, False, 0, -1, 21, 5.5, "5", "auto")
        )
        invalid_values = tuple(invalid_values) + tuple(
            {"duration_seconds": value} for value in (True, False, 0, -1, 16, 4.5, "4")
        ) + (
            {"aspect_ratio": "8:5"},
            {"aspect_ratio": "C:\\secret"},
            {"resolution": "1080p"},
            {"resolution": "C:\\secret"},
            {"version": "https://example.test/version"},
            {"version": r"C:\\private\\version"},
        )
        for values in invalid_values:
            with self.subTest(values=values):
                with self.assertRaises(ValueError):
                    self.contract.ProviderReceipt(
                        provider_id="comfyui-local",
                        target_id="minimax-h3-t2v",
                        requested={"prompt": "artist", **values},
                    )

    def test_generation_request_provider_and_target_ids_are_canonical_public_identifiers(self) -> None:
        valid = self.contract.GenerationRequest(
            provider_id="studio:provider-v1",
            target_id="target-v1",
            args={"prompt": "artist"},
        )
        self.assertEqual(valid.provider_id, "studio:provider-v1")
        for field_name in ("provider_id", "target_id"):
            for bad in (
                r"C:\\secret",
                "/secret",
                "https://example.test/id",
                "file://secret",
                " id",
                "id ",
                "id\x00suffix",
            ):
                with self.subTest(field_name=field_name, bad=bad):
                    kwargs = {"provider_id": "studio:provider-v1", "target_id": "target-v1", "args": {"prompt": "artist"}}
                    kwargs[field_name] = bad
                    with self.assertRaises(ValueError):
                        self.contract.GenerationRequest(**kwargs)

        with self.assertRaises(ValueError):
            self.contract.ProviderReceipt(
                provider_id=StartsWithBomb("ordinary-id"),
                target_id="target-v1",
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
