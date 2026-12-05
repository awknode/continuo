"""Model roles of a target, the files on this machine that fit each role, and why a file does not fit.

In a ComfyUI graph the artist swaps a model file at its loader. Continuo ships fixed graphs, so this module is the one
place that answers, for any shipped target (``workflows/<target>/``):

* ``roles(target)``: each model role (diffusion model, text encoder, VAE, LoRA, checkpoint ...) with its default file,
  its ComfyUI folder kind, the loader input that holds it and every JSON pointer it is written at. The manifest's own
  ``models`` block is the source when it has one; otherwise each loader input in the graph that holds a model file is a
  role, named after the catalog's role when the catalog lists that file.
* ``candidates(role)``: the file names of the role's folder kind in every folder ComfyUI reads (the models folder,
  ``<ComfyUI>/models`` and every base path of ``extra_model_paths.yaml``) plus the engine's live loader list.
* ``check(role, name)``: fits, does_not_fit (with the reason in words) or unchecked. Only the safetensors header is
  read (a bounded read, never the weights): every ``.weight``/``.bias`` tensor of the role's default file must exist in
  the candidate with the same shape; extra tensors are allowed (a hybrid or a fine-tune adds keys). A file whose layout
  cannot be read is offered unchecked, never refused for that alone. A role whose folder is ``loras`` is checked by
  ``check_lora`` instead (below).
* ``check_lora``: a LoRA is not a copy of the role's default LoRA. Its rank, its alpha, how many modules it trains and
  extra key kinds (``.alpha``, ``.diff``, ``.diff_b``, ``.dora_scale``) differ from file to file and never decide
  whether it fits. What decides is whether the modules it patches exist in the model it is applied to with the same
  input and output size. The reference is the target's default diffusion model file: it holds every module a LoRA can
  patch, and its int8 files keep each module's ``.weight`` as ``[out, in]`` next to the ``weight_scale`` and
  ``comfy_quant`` tensors, so the sizes are read from the header as for a full-precision file. Only when that file is not
  on this machine is the role's default LoRA the reference; it names only the modules it trains, so a LoRA that shares
  none of them is then unchecked, never refused. Both key conventions are read: dotted ``diffusion_model.<module>``
  (or ``transformer.`` or none) with ``lora_A``/``lora_B``, and ``lora_unet_<module with _>`` with
  ``lora_down``/``lora_up``, whose underscore name is matched against the reference's module names with ``.`` written as
  ``_``. A LoRA is refused only when a shared module has another input or output size, or when the reference is the
  model and none of the LoRA's modules is in it (a LoRA for another model).
* ``lora_notes``: a plain note when a chosen file already holds what a fixed LoRA of the target adds. Nothing is
  switched; the artist decides.
* ``apply(graph, roles, files)``: writes a ``files: {role: name}`` choice into a copy of a compiled graph.

Stdlib only; loadable by file path (routes, agent tools) or inside the generation package.
"""
from __future__ import annotations

import copy
import json
import os
import re
import struct
import threading
from pathlib import Path
from typing import Any, Iterable, Mapping

if __package__:
    from . import model_catalog as _catalog
    from .comfy_root import comfy_models, comfy_root
else:  # loaded by file path
    import importlib.util as _util

    def _load(name: str, filename: str) -> Any:
        spec = _util.spec_from_file_location(name, Path(__file__).resolve().with_name(filename))
        module = _util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    _catalog = _load("film_suite_model_choice_catalog", "model_catalog.py")
    _root_module = _load("film_suite_model_choice_comfy_root", "comfy_root.py")
    comfy_models = _root_module.comfy_models
    comfy_root = _root_module.comfy_root

SCHEMA = "studio.model-choices/1"
# A header above this is not a model layout this module compares (the largest shipped header is ~100 KB).
MAX_HEADER_BYTES = 8 << 20
MAX_NAME = 400
SAFETENSORS_SUFFIXES = frozenset({".safetensors", ".sft"})
_TARGET = re.compile(r"^[a-z0-9][a-z0-9.\-]{0,79}$")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")

# ComfyUI's folder kinds with the alias folders ComfyUI reads for them (comfy folder_paths); a kind not listed reads
# only its own folder name. extra_model_paths.yaml may name a kind by any of its aliases.
FOLDER_ALIASES: dict[str, tuple[str, ...]] = {
    "diffusion_models": ("diffusion_models", "unet"),
    "text_encoders": ("text_encoders", "clip"),
    "checkpoints": ("checkpoints",),
}

# A loader input holding a model file -> (role, folder kind). Inputs whose meaning depends on the node class are keyed
# by (class, input). A loader not listed here is not offered as a choice (its folder kind is not known).
_INPUT_ROLES: dict[str, tuple[str, str]] = {
    "unet_name": ("diffusion_model", "diffusion_models"),
    "clip_name": ("text_encoder", "text_encoders"),
    "vae_name": ("vae", "vae"),
    "lora_name": ("lora", "loras"),
    "ckpt_name": ("checkpoint", "checkpoints"),
    "codec_name": ("codec", "vae"),
}
_CLASS_INPUT_ROLES: dict[tuple[str, str], tuple[str, str]] = {
    ("ModelPatchLoader", "name"): ("control_patch", "model_patches"),
    ("Drama3Loader", "model_name"): ("diffusion_model", "diffusion_models"),
    ("MinimaxH3LatentUpscaler3D", "model_name"): ("latent_upscaler", "latent_upscale_models"),
    ("FrameInterpolationModelLoader", "model_name"): ("frame_interpolation", "frame_interpolation"),
}
_WORDS = {"vae": "VAE", "lora": "LoRA"}


class ModelChoiceError(ValueError):
    """A request against the role table that cannot be answered; ``code`` is stable, the message is the user's words."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


# --- the role table --------------------------------------------------------------------------------------------------

def workflows_root() -> Path:
    """The shipped workflows: the repository's, else the installed dashboard's copy."""
    here = Path(__file__).resolve()
    repository = here.parents[4] / "workflows"
    return repository if repository.is_dir() else here.parents[1] / "workflows"


def label(role_id: str) -> str:
    return " ".join(_WORDS.get(word, word) for word in role_id.split("_"))


def _read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _pointer_parts(pointer: str) -> list[str]:
    if type(pointer) is not str or not pointer.startswith("/"):
        raise ModelChoiceError("pointer_invalid", f"{pointer!r} is not a JSON pointer")
    return [part.replace("~1", "/").replace("~0", "~") for part in pointer[1:].split("/")]


def _graph_files(folder: Path, manifest: Mapping[str, Any]) -> dict[str | None, Path]:
    """The API graph(s) of a target: ``None`` keys the single graph, a graph id each graph of a multi-graph target."""
    graphs = manifest.get("graphs")
    if isinstance(graphs, dict) and graphs:
        return {str(gid): folder / str(entry.get("api_file", "")) for gid, entry in graphs.items() if isinstance(entry, dict)}
    named = (manifest.get("workflow") or {}).get("api_file") if isinstance(manifest.get("workflow"), dict) else None
    for candidate in (named, manifest.get("api_file"), "workflow-api.json"):
        if isinstance(candidate, str) and (folder / candidate).is_file():
            return {None: folder / candidate}
    out: dict[str | None, Path] = {}
    for path in sorted(folder.glob("*.json")):  # e.g. the stems target: one graph per split, no index in the manifest
        if path.name == "manifest.json":
            continue
        try:
            body = _read_json(path)
        except (OSError, ValueError):
            continue
        if isinstance(body, dict) and body and all(isinstance(n, dict) and "class_type" in n for n in body.values()):
            out[path.stem] = path
    return out


def _catalog_roles(target: str) -> dict[str, str]:
    """file name -> the catalog's role id, for the catalog variant that runs ``target``."""
    try:
        catalog = _catalog.load_catalog()
    except Exception:  # noqa: BLE001 - without the catalog the loader's own role names stand
        return {}
    for family in catalog.get("families", ()):
        for variant in family.get("variants", ()):
            descriptor = (variant.get("workflow") or {}).get("descriptor") or {}
            if descriptor.get("target_id") == target or target in (variant.get("suite_targets") or ()):
                return {name: role for role, spec in (variant.get("files") or {}).items() for name in spec.get("names", ())}
    return {}


def _node_input(graph: Mapping[str, Any], pointer: str) -> tuple[Any, str | None, str | None]:
    """(value, node class, input name) at ``/<node>/inputs/<input>``; (None, None, None) when the graph lacks it."""
    parts = _pointer_parts(pointer)
    if len(parts) != 3 or parts[1] != "inputs":
        return None, None, None
    node = graph.get(parts[0]) if isinstance(graph, dict) else None
    if not isinstance(node, dict) or not isinstance(node.get("inputs"), dict) or parts[2] not in node["inputs"]:
        return None, None, None
    return node["inputs"][parts[2]], node.get("class_type"), parts[2]


def _manifest_roles(target: str, models: Mapping[str, Any], graphs: Mapping[str | None, Any]) -> list[dict[str, Any]]:
    graph = graphs.get(None) if None in graphs else next(iter(graphs.values()), {})
    out = []
    for role_id, spec in models.items():
        if not isinstance(spec, dict):
            continue
        pointer = spec.get("assertion_pointer") or spec.get("pointer")
        default = spec.get("filename")
        if type(pointer) is not str or type(default) is not str:
            continue
        _value, class_type, input_name = _node_input(graph, pointer)
        out.append({
            "target": target, "role": role_id, "label": label(role_id), "folder": spec.get("folder"), "default": default,
            "loader": {"class_type": class_type, "input": input_name} if class_type else None,
            "pointers": [{"graph": None, "pointer": pointer}],
        })
    return out


def _graph_roles(target: str, graphs: Mapping[str | None, Any], manifest_models: Any) -> list[dict[str, Any]]:
    """Each loader input holding a model file is a role; one file at several pointers is one role."""
    listed = {entry.get("name"): entry.get("folder") for entry in manifest_models if isinstance(entry, dict)} \
        if isinstance(manifest_models, list) else {}
    named = _catalog_roles(target)
    found: list[dict[str, Any]] = []  # in graph order
    for gid, graph in graphs.items():
        for node_id, node in (graph or {}).items():
            if not isinstance(node, dict) or not isinstance(node.get("inputs"), dict):
                continue
            class_type = node.get("class_type")
            for input_name, value in node["inputs"].items():
                if type(value) is not str or Path(value).suffix.lower() not in _catalog.MODEL_SUFFIXES:
                    continue
                kind = _CLASS_INPUT_ROLES.get((class_type, input_name)) or _INPUT_ROLES.get(input_name)
                if kind is None:
                    continue
                base, folder = kind
                base = named.get(value) or base
                folder = listed.get(value) or folder
                pointer = {"graph": gid, "pointer": f"/{node_id}/inputs/{input_name}"}
                same = next((row for row in found if row["default"] == value and row["_base"] == base), None)
                if same is not None:
                    same["pointers"].append(pointer)
                    continue
                found.append({"_base": base, "_graph": gid, "target": target, "folder": folder,
                              "default": value, "loader": {"class_type": class_type, "input": input_name},
                              "pointers": [pointer]})
    by_base: dict[str, list[dict[str, Any]]] = {}
    for row in found:
        by_base.setdefault(row["_base"], []).append(row)
    out = []
    for base, rows in by_base.items():
        graphs_of = [row["_graph"] for row in rows]
        for index, row in enumerate(rows):
            if len(rows) == 1:
                role_id = base
            elif None not in graphs_of and len(set(graphs_of)) == len(graphs_of):
                role_id = f"{base}_{row['_graph']}"  # one file per graph: the stage names it
            else:
                role_id = base if index == 0 else f"{base}_{index + 1}"
            out.append({"target": row["target"], "role": role_id, "label": label(role_id), "folder": row["folder"],
                        "default": row["default"], "loader": row["loader"], "pointers": row["pointers"]})
    return out


def roles(target: str, *, root: Path | None = None) -> list[dict[str, Any]]:
    """The model roles of one shipped target, each with its default file, folder kind, loader and pointers."""
    base = Path(root) if root is not None else workflows_root()
    folder = base / str(target)
    if type(target) is not str or not _TARGET.fullmatch(target) or not (folder / "manifest.json").is_file():
        raise ModelChoiceError("unknown_target", f"There is no model target named {target}")
    try:
        manifest = _read_json(folder / "manifest.json")
        graphs = {gid: _read_json(path) for gid, path in _graph_files(folder, manifest).items() if path.is_file()}
    except (OSError, ValueError) as exc:
        raise ModelChoiceError("target_unreadable", f"The files of {target} cannot be read") from exc
    models = manifest.get("models")
    if isinstance(models, dict) and models:
        return _manifest_roles(target, models, graphs)
    return _graph_roles(target, graphs, models)


def find_role(table: Iterable[Mapping[str, Any]], role_id: str) -> dict[str, Any]:
    table = list(table)
    for role in table:
        if role["role"] == role_id:
            return dict(role)
    target = table[0]["target"] if table else "this target"
    raise ModelChoiceError("unknown_role", f"{target} has no model role {role_id}; its roles are "
                                           f"{', '.join(role['role'] for role in table) or 'none'}")


# --- files on this machine -------------------------------------------------------------------------------------------

def _norm(name: str) -> str:
    return name.replace("\\", "/")


def folder_roots(folder: str, root: Path | None = None) -> list[Path]:
    """Every folder ComfyUI reads ``folder`` files from, in its order: the models folder setting (when set),
    ``<ComfyUI>/models/<alias>`` and each base path of ``extra_model_paths.yaml`` that names the kind or an alias."""
    aliases = FOLDER_ALIASES.get(folder, _catalog.FOLDER_KINDS.get(folder, (folder,)))
    comfy = Path(root) if root is not None else comfy_root()
    out: list[Path] = []
    configured = comfy_models()
    for models in ([Path(configured)] if configured else []) + [comfy / "models"]:
        out += [models / sub for sub in aliases]
    for base, section in _catalog._read_extra_paths(comfy):
        for key in aliases:
            value = section.get(key)
            for line in (value.splitlines()[:8] if type(value) is str else ()):
                if line.strip():
                    candidate = base / line.strip()
                    if candidate not in out:
                        out.append(candidate)
    return out


def locate(folder: str, name: str, root: Path | None = None) -> Path | None:
    """The first regular file ``name`` in the role's folders (never through a link), else None."""
    if type(name) is not str or not name or ".." in _norm(name).split("/"):
        return None
    for base in folder_roots(folder, root):
        path = base / _norm(name)
        try:
            if _catalog._is_link(base) or _catalog._is_link(path) or not path.is_file():
                continue
        except OSError:
            continue
        return path
    return None


def candidates(role: Mapping[str, Any], *, live: Iterable[str] | None = None, root: Path | None = None) -> list[dict[str, Any]]:
    """The file names this machine has for the role's folder kind (``folder``) and the engine lists (``engine``)."""
    names: set[str] = set()
    budget = [_catalog.MAX_SCAN]
    for base in folder_roots(role["folder"], root):
        if _catalog._scan_root(base, names, _catalog.MAX_ENTRIES, budget):
            break
    engine = {_norm(name) for name in (live or ()) if type(name) is str and Path(name).suffix.lower() in _catalog.MODEL_SUFFIXES}
    rows = []
    for name in sorted(names | engine, key=str.lower):
        rows.append({"name": name, "sources": [source for source, held in (("folder", name in names), ("engine", name in engine)) if held]})
    return rows


# --- the header check ------------------------------------------------------------------------------------------------

_HEADERS: dict[tuple[str, int, int], dict[str, list[int]]] = {}
_HEADERS_LOCK = threading.Lock()


def forget_headers() -> None:
    with _HEADERS_LOCK:
        _HEADERS.clear()


class _Unreadable(Exception):
    pass


def read_layout(path: Path) -> dict[str, list[int]]:
    """Tensor name -> shape from a safetensors header: 8 bytes and the JSON header, never a tensor byte."""
    info = path.stat()
    key = (str(path), info.st_size, info.st_mtime_ns)
    with _HEADERS_LOCK:
        if key in _HEADERS:
            return _HEADERS[key]
    with open(path, "rb") as handle:
        prefix = handle.read(8)
        if len(prefix) != 8:
            raise _Unreadable("the file is too short to hold a safetensors header")
        (length,) = struct.unpack("<Q", prefix)
        if length < 2 or length > MAX_HEADER_BYTES or 8 + length > info.st_size:
            raise _Unreadable("its safetensors header is not readable")
        raw = handle.read(length)
    try:
        header = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise _Unreadable("its safetensors header is not readable") from None
    if not isinstance(header, dict):
        raise _Unreadable("its safetensors header is not readable")
    layout = {name: [int(n) for n in entry["shape"]] for name, entry in header.items()
              if name != "__metadata__" and isinstance(entry, dict) and isinstance(entry.get("shape"), list)
              and all(type(n) is int for n in entry["shape"])}
    with _HEADERS_LOCK:
        if len(_HEADERS) > 512:
            _HEADERS.clear()
        _HEADERS[key] = layout
    return layout


def _shape(shape: list[int]) -> str:
    return "x".join(str(n) for n in shape) or "a scalar"


def _count(n: int, one: str, many: str) -> str:
    return f"{n} {one}" if n == 1 else f"{n} {many}"


def _examples(items: list[str]) -> str:
    shown = ", ".join(items[:3])
    return shown + (f" and {len(items) - 3} more" if len(items) > 3 else "")


def compare(reference: Mapping[str, list[int]], candidate: Mapping[str, list[int]]) -> tuple[list[str], list[str]]:
    """(missing tensors, shape differences) of ``candidate`` against the role's default layout."""
    keys = [k for k in reference if k.endswith((".weight", ".bias"))] or list(reference)
    missing = [k for k in sorted(keys) if k not in candidate]
    shaped = [f"{k} is {_shape(candidate[k])}, the role needs {_shape(reference[k])}"
              for k in sorted(keys) if k in candidate and list(candidate[k]) != list(reference[k])]
    return missing, shaped


# --- the LoRA check --------------------------------------------------------------------------------------------------

# The down half of a LoRA pair is [rank, in, ...], the up half [out, rank, ...]; both conventions and the peft adapter
# name are read. Every other key kind (alpha, diff, diff_b, dora_scale, LoKr factors) is not a size and is skipped.
_LORA_PAIR = re.compile(r"^(?P<module>.+?)\.(?P<half>lora_A|lora_B|lora_down|lora_up)(?:\.default)?\.weight$")
_DOWN = frozenset({"lora_A", "lora_down"})
# Prefixes a LoRA trainer writes before a module name of the diffusion model. Underscore prefixes mark the flattened
# (kohya) names; the dotted ones are stripped as they are.
_DOTTED_PREFIXES = ("model.diffusion_model.", "diffusion_model.", "base_model.model.", "transformer.", "unet.")
_FLAT_PREFIXES = ("lora_unet_", "lora_transformer_", "lycoris_")


def _strip(name: str, prefixes: tuple[str, ...]) -> str:
    for prefix in prefixes:
        if name.startswith(prefix):
            return name[len(prefix):]
    return name


def model_modules(layout: Mapping[str, list[int]]) -> dict[str, tuple[int, int]]:
    """Module name -> (in, out) of a model layout: every ``.weight`` with two or more dimensions ([out, in, ...])."""
    out: dict[str, tuple[int, int]] = {}
    for key, shape in layout.items():
        if key.endswith(".weight") and len(shape) >= 2:
            out[_strip(key[: -len(".weight")], _DOTTED_PREFIXES)] = (int(shape[1]), int(shape[0]))
    return out


def lora_modules(layout: Mapping[str, list[int]]) -> dict[str, dict[str, Any]]:
    """Module name as the LoRA writes it -> {"flat": kohya underscore name, "in": n, "out": n} for each pair it holds."""
    out: dict[str, dict[str, Any]] = {}
    for key, shape in layout.items():
        match = _LORA_PAIR.match(key)
        if match is None or len(shape) < 2:
            continue
        raw = match.group("module")
        flat_name = _strip(raw, _FLAT_PREFIXES)
        flat = "." not in raw or flat_name != raw
        module = flat_name if flat_name != raw else _strip(raw, _DOTTED_PREFIXES)
        entry = out.setdefault(module, {"flat": flat and "." not in module, "in": None, "out": None})
        if match.group("half") in _DOWN:
            entry["in"] = int(shape[1])
        else:
            entry["out"] = int(shape[0])
    return out


def _resolve(lora: Mapping[str, Mapping[str, Any]], reference: Mapping[str, tuple[int, int]]) -> dict[str, str | None]:
    """LoRA module -> the reference module it patches (None when the reference has no such module)."""
    flat = {name.replace(".", "_"): name for name in reference}
    return {module: (flat.get(module) if entry["flat"] else (module if module in reference else None))
            for module, entry in lora.items()}


def _sizes(sizes: tuple[Any, Any]) -> str:
    return f"{sizes[0] if sizes[0] is not None else '?'} in and {sizes[1] if sizes[1] is not None else '?'} out"


def _diffusion_default(role: Mapping[str, Any], table: Iterable[Mapping[str, Any]] | None) -> str | None:
    try:
        rows = list(table) if table is not None else roles(role["target"])
    except ModelChoiceError:
        return None
    return next((row["default"] for row in rows if row.get("folder") == "diffusion_models"), None)


def check_lora(role: Mapping[str, Any], name: str, layout: Mapping[str, list[int]], *, root: Path | None = None,
               table: Iterable[Mapping[str, Any]] | None = None) -> dict[str, Any]:
    """Whether the LoRA ``name`` (header ``layout``) fits the role: its modules against the target's diffusion model."""
    role_words, default = role["label"], role["default"]

    def unchecked(why: str) -> dict[str, Any]:
        return {"name": name, "state": "unchecked", "reason": f"{why}; it is offered unchecked"}

    lora = lora_modules(layout)
    if not lora:
        return unchecked(f"{name} holds no lora_A/lora_B or lora_down/lora_up pair, so the modules it patches cannot be "
                         f"read")
    model_name = _diffusion_default(role, table)
    model_path = locate("diffusion_models", model_name, root) if model_name else None
    reference: dict[str, tuple[int, int]] | None = None
    if model_path is not None:
        try:
            reference = model_modules(read_layout(model_path))
        except (_Unreadable, OSError):
            reference = None
    complete = bool(reference)
    source = model_name if complete else default
    if not complete:
        default_path = locate(role["folder"], default, root)
        if default_path is None:
            return unchecked(f"neither {model_name or 'the diffusion model'} nor {default} is on this machine, so there "
                             f"is nothing to compare {name} with")
        try:
            reference = {module: (entry["in"], entry["out"]) for module, entry in lora_modules(read_layout(default_path)).items()}
        except (_Unreadable, OSError):
            return unchecked(f"the header of {default} cannot be read, so there is nothing to compare {name} with")
        if not reference:
            return unchecked(f"{default} holds no LoRA pair to compare {name} with")
    resolved = _resolve(lora, reference)
    shared = {module: target for module, target in resolved.items() if target is not None}
    if not shared:
        if not complete:
            return unchecked(f"{name} trains none of the modules {default} trains, and {model_name or 'the diffusion model'} "
                             f"is not on this machine to look them up")
        modules = sorted(lora)
        return {"name": name, "state": "does_not_fit",
                "reason": f"{name} does not fit the {role_words} role of {role['target']}: none of its "
                          f"{_count(len(modules), 'module', 'modules')} ({_examples(modules)}) is in {source}, so it is a "
                          f"LoRA for another model",
                "differences": {"missing": len(modules), "shape": 0}}
    shaped = []
    for module, target in sorted(shared.items()):
        entry, need = lora[module], reference[target]
        if any(have is not None and want is not None and have != want
               for have, want in ((entry["in"], need[0]), (entry["out"], need[1]))):
            shaped.append(f"{target} takes {_sizes((entry['in'], entry['out']))}, the module in {source} takes {_sizes(need)}")
    if shaped:
        return {"name": name, "state": "does_not_fit",
                "reason": f"{name} does not fit the {role_words} role of {role['target']}: "
                          f"{_count(len(shaped), 'module it patches has another size', 'modules it patches have another size')} "
                          f"({_examples(shaped)})",
                "differences": {"missing": 0, "shape": len(shaped)}}
    absent = len(lora) - len(shared)
    reason = (f"the {_count(len(shared), 'module', 'modules')} {name} patches "
              f"{'is' if len(shared) == 1 else 'are'} in {source} with the same sizes")
    if absent:
        reason += f"; {_count(absent, 'other module is', 'other modules are')} not in {source} and "
        reason += "is skipped by the engine" if absent == 1 else "are skipped by the engine"
    return {"name": name, "state": "fits", "reason": reason}


def check(role: Mapping[str, Any], name: str, *, root: Path | None = None,
          table: Iterable[Mapping[str, Any]] | None = None) -> dict[str, Any]:
    """Whether ``name`` fits the role: ``fits``, ``does_not_fit`` (with the reason) or ``unchecked`` (with why).
    ``table`` is the target's role table (read again when not given); only a LoRA role uses it."""
    role_words, default, folder = role["label"], role["default"], role["folder"]
    if type(name) is not str or not name or len(name) > MAX_NAME or _CONTROL.search(name):
        return {"name": str(name)[:MAX_NAME], "state": "does_not_fit", "reason": "That is not a model file name"}
    if _norm(name) == _norm(default):
        return {"name": name, "state": "fits", "reason": f"the {role_words} file the target ships with"}

    def unchecked(why: str) -> dict[str, Any]:
        return {"name": name, "state": "unchecked", "reason": f"{why}; it is offered unchecked"}

    if Path(name).suffix.lower() not in SAFETENSORS_SUFFIXES:
        return unchecked(f"{name} is not a safetensors file, so its tensor layout cannot be read")
    path = locate(folder, name, root)
    if path is None:
        return unchecked(f"{name} is not in this machine's {folder} folders (the engine may read it from elsewhere), so its layout cannot be read")
    if folder == "loras":
        try:
            layout = read_layout(path)
        except (_Unreadable, OSError) as exc:
            return unchecked(f"{name} cannot be compared: {exc}" if isinstance(exc, _Unreadable) else f"{name} cannot be read")
        return check_lora(role, name, layout, root=root, table=table)
    reference_path = locate(folder, default, root)
    if reference_path is None:
        return unchecked(f"{default} is not on this machine, so there is nothing to compare {name} with")
    try:
        layout = read_layout(path)
    except (_Unreadable, OSError) as exc:
        return unchecked(f"{name} cannot be compared: {exc}" if isinstance(exc, _Unreadable) else f"{name} cannot be read")
    try:
        reference = read_layout(reference_path)
    except (_Unreadable, OSError):
        return unchecked(f"the header of {default} cannot be read, so there is nothing to compare {name} with")
    missing, shaped = compare(reference, layout)
    if not missing and not shaped:
        return {"name": name, "state": "fits", "reason": f"every tensor of {default} is in {name} with the same shape"}
    parts = []
    if missing:
        parts.append(f"{_count(len(missing), 'tensor is missing', 'tensors are missing')} ({_examples(missing)})")
    if shaped:
        parts.append(f"{_count(len(shaped), 'tensor has another shape', 'tensors have another shape')} ({_examples(shaped)})")
    return {"name": name, "state": "does_not_fit",
            "reason": f"{name} does not fit the {role_words} role of {role['target']}: its tensor layout differs from "
                      f"{default}: {'; '.join(parts)}",
            "differences": {"missing": len(missing), "shape": len(shaped)}}


# --- a fixed LoRA the chosen file already holds ------------------------------------------------------------------------

def lora_notes(target: str, role: Mapping[str, Any], name: str, table: Iterable[Mapping[str, Any]] | None = None) -> list[str]:
    """Plain notes when ``name`` (a model file) already carries what a fixed LoRA of the target adds.

    The evidence is the file name: a fixed LoRA role ``<word>_lora`` (turbo_lora) and a chosen file whose name holds the
    word while the default's does not (``..._TURBO-hybrid_...``). Nothing is switched; the note says so.
    """
    if role.get("folder") == "loras" or type(name) is not str:
        return []
    lowered, default = name.lower(), str(role.get("default", "")).lower()
    notes = []
    for other in (table if table is not None else roles(target)):
        if other.get("folder") != "loras" or not str(other.get("role", "")).endswith("_lora"):
            continue
        word = str(other["role"])[: -len("_lora")].lower()
        if word and word in lowered and word not in default:
            notes.append(f"{name} already holds {word} by its name, and the target's fixed {other['label']} "
                         f"({other['default']}) still runs on top of it: nothing is switched. Turn the {other['label']} "
                         f"off yourself if you do not want both.")
    return notes


# --- writing a choice into a compiled graph copy ----------------------------------------------------------------------

def apply(graph: Mapping[str, Any], table: Iterable[Mapping[str, Any]], files: Mapping[str, str], *,
          graph_id: str | None = None) -> dict[str, Any]:
    """A copy of ``graph`` with each chosen file written at its role's pointers in this graph (``graph_id`` names the
    graph of a multi-graph target). The source graph is never changed; whether a file fits is ``check``'s answer."""
    table = list(table)
    out = copy.deepcopy(dict(graph))
    for role_id, name in (files or {}).items():
        role = find_role(table, role_id)
        if type(name) is not str or not name or len(name) > MAX_NAME or _CONTROL.search(name):
            raise ModelChoiceError("file_invalid", f"The {role['label']} file name is not a model file name")
        for pointer in role["pointers"]:
            if pointer["graph"] != graph_id and pointer["graph"] is not None:
                continue
            parts = _pointer_parts(pointer["pointer"])
            node = out.get(parts[0]) if len(parts) == 3 else None
            if not isinstance(node, dict) or not isinstance(node.get("inputs"), dict) or parts[2] not in node["inputs"]:
                raise ModelChoiceError("pointer_missing", f"The graph has no {role['label']} loader at {pointer['pointer']}")
            node["inputs"][parts[2]] = name
    return out


__all__ = ["MAX_HEADER_BYTES", "ModelChoiceError", "SCHEMA", "apply", "candidates", "check", "check_lora", "compare",
           "find_role", "folder_roots", "forget_headers", "label", "locate", "lora_modules", "lora_notes", "model_modules",
           "read_layout", "roles", "workflows_root"]
