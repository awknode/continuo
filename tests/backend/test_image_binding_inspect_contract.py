from __future__ import annotations

import copy
import importlib
import importlib.util
import json
import sys
import unittest
from pathlib import Path
from types import ModuleType

from tests.backend.helpers import repository_root


_PACKAGE = "image_binding_inspect_contract_test_core"
_PROJECT_ID = "prj_99999999999999999999999999999999"


def _load_core() -> ModuleType:
    root = repository_root()
    directory = root / "backend" / "film-suite" / "dashboard" / "studio_core" / "image_core"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE,
        directory / "__init__.py",
        submodule_search_locations=[str(directory)],
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("image core package unavailable")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE] = package
    spec.loader.exec_module(package)
    return importlib.import_module(f"{_PACKAGE}.film_binding_contract")


def _valid_response() -> dict[str, object]:
    root = repository_root()
    envelope = json.loads(
        (
            root
            / "tests"
            / "fixtures"
            / "image-contract"
            / "examples"
            / "bindings-v1.json"
        ).read_text(encoding="utf-8")
    )
    binding = copy.deepcopy(envelope["state"]["bindings"][0])
    active = next(
        adoption
        for adoption in binding["adoptions"]
        if adoption["adoption_id"] == binding["active_adoption_id"]
    )
    return {
        "schema": "studio.image-binding-inspect/1",
        "project_id": envelope["project_id"],
        "bindings_revision": envelope["revision"],
        "binding": binding,
        "active_adoption": copy.deepcopy(active),
        "snapshot": copy.deepcopy(active["snapshot"]),
        "availability": "available",
        "use_allowed": True,
    }


class ImageBindingInspectContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.contract = _load_core()

    def test_valid_response_is_closed_and_returned_as_defensive_copy(self) -> None:
        value = _valid_response()
        result = self.contract.validate_image_binding_inspect_response(value, _PROJECT_ID)

        self.assertEqual(result, value)
        self.assertIsNot(result, value)
        self.assertEqual(
            self.contract.validate_image_binding_inspect_response_v1(value, _PROJECT_ID),
            value,
        )
        result["binding"]["label"] = "only in returned projection"
        self.assertNotEqual(result["binding"]["label"], value["binding"]["label"])

    def test_response_rejects_unknown_top_level_keys_and_historical_operation_shape(self) -> None:
        for mutation in (
            lambda value: value.update(extra=True),
            lambda value: value.update(schema="studio.image-operation/1", kind="film_image_inspect_result"),
            lambda value: value.update(revision=2),
        ):
            value = _valid_response()
            mutation(value)
            with self.subTest(value=value):
                with self.assertRaises(self.contract.FilmBindingContractError):
                    self.contract.validate_image_binding_inspect_response(value, _PROJECT_ID)

    def test_response_rejects_identity_or_nested_contract_mismatches(self) -> None:
        mutations = {
            "wrong-project": lambda value: value.update(project_id="prj_" + "a" * 32),
            "wrong-binding-active-adoption": lambda value: value["binding"].update(
                active_adoption_id="imgadopt_" + "a" * 32
            ),
            "wrong-active-adoption": lambda value: value["active_adoption"].update(
                adoption_id="imgadopt_" + "a" * 32
            ),
            "wrong-snapshot": lambda value: value["snapshot"]["revision"].update(
                revision_id="imgrev_" + "a" * 32
            ),
            "unknown-nested-key": lambda value: value["snapshot"].update(extra=True),
        }
        for name, mutation in mutations.items():
            value = _valid_response()
            mutation(value)
            with self.subTest(mutation=name):
                with self.assertRaises(self.contract.FilmBindingContractError):
                    self.contract.validate_image_binding_inspect_response(value, _PROJECT_ID)

    def test_availability_is_independent_but_use_allowed_is_strict(self) -> None:
        for availability in ("available", "missing", "denied", "changed"):
            value = _valid_response()
            value["availability"] = availability
            value["use_allowed"] = availability == "available"
            self.assertEqual(
                self.contract.validate_image_binding_inspect_response(value, _PROJECT_ID),
                value,
            )

        for bad_use_allowed in (1, 0, "true", None):
            value = _valid_response()
            value["use_allowed"] = bad_use_allowed
            with self.subTest(use_allowed=bad_use_allowed):
                with self.assertRaises(self.contract.FilmBindingContractError):
                    self.contract.validate_image_binding_inspect_response(value, _PROJECT_ID)

    def test_schema_preserves_the_nonempty_active_adoption_bound(self) -> None:
        import jsonschema

        root = repository_root()
        schema_path = (
            root
            / "tests"
            / "fixtures"
            / "image-contract"
            / "image-binding-inspect.schema.json"
        )
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        value = _valid_response()
        value["binding"]["adoptions"] = []
        with self.assertRaises(jsonschema.ValidationError):
            jsonschema.Draft202012Validator(schema).validate(value)

    def test_schema_publishes_the_separate_runtime_response_bound(self) -> None:
        root = repository_root()
        schema = json.loads(
            (
                root
                / "tests"
                / "fixtures"
                / "image-contract"
                / "image-binding-inspect.schema.json"
            ).read_text(encoding="utf-8")
        )

        self.assertEqual(schema.get("x-canonical-max-bytes"), self.contract.MAX_INSPECT_RESPONSE_BYTES)
        self.assertGreater(self.contract.MAX_INSPECT_RESPONSE_BYTES, self.contract.MAX_BINDING_BYTES)

    def test_published_schema_and_example_validate_without_the_historical_operation_envelope(self) -> None:
        root = repository_root()
        fixture_dir = root / "tests" / "fixtures" / "image-contract"
        schema = json.loads(
            (fixture_dir / "image-binding-inspect.schema.json").read_text(encoding="utf-8")
        )
        example = json.loads(
            (
                fixture_dir / "u5" / "inspect-response" / "response-image-binding-inspect.json"
            ).read_text(encoding="utf-8")
        )
        import jsonschema

        jsonschema.Draft202012Validator(schema).validate(example)
        self.assertEqual(
            self.contract.validate_image_binding_inspect_response(example, _PROJECT_ID),
            example,
        )


if __name__ == "__main__":
    unittest.main()
