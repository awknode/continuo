from __future__ import annotations


# --- Model choices (MOD-059): each model role of a target and the files on this machine that fit it ------------------
# One read for the page and for Hermes (agent tool continuo_model_choices). The role table, the folders and the header
# check are generation/model_choice.py; here: the engine's live loader lists (GET /object_info/<loader>, never a
# queued job) and the answer per role. A file is listed under fits, does_not_fit (with the reason in words) or
# unchecked (its layout cannot be read, e.g. not safetensors: offered, never refused for that alone). Nothing here
# changes a graph or a submit; the choice is written by the submit paths that take ``files``.
def _load_model_choice_module() -> Any:
    spec = importlib.util.spec_from_file_location("film_suite_model_choice", Path(__file__).with_name("generation") / "model_choice.py")
    if spec is None or spec.loader is None:
        raise RuntimeError("The model choice module is unavailable.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_model_choice_module = _load_model_choice_module()
_MODEL_CHOICES_ENGINE_SECONDS = 10.0
_MODEL_CHOICES_MAX_FILES = 400  # per role: a LoRA folder can hold hundreds; each costs one bounded header read


class ModelChoicesValidationRoute(APIRoute):
    """A bad body names the field it got wrong, never a value."""

    def get_route_handler(self):
        original_route_handler = super().get_route_handler()

        async def finite_handler(request):
            try:
                return await original_route_handler(request)
            except RequestValidationError as exc:
                return _named_field_error(exc) or JSONResponse(status_code=422, content={"error": {
                    "code": "invalid_request", "message": "target_id is missing or not a target name; one target name is minimax-h3-frames-v1"}})

        return finite_handler


model_choices_router = APIRouter(route_class=ModelChoicesValidationRoute)


class ModelChoicesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    target_id: str = Field(min_length=1, max_length=80, pattern=r"^[a-z0-9][a-z0-9.\-]{0,79}$")
    role: str | None = Field(default=None, min_length=1, max_length=64, pattern=r"^[a-z0-9_]{1,64}$")


async def _model_choices_live(table: list[dict[str, Any]]) -> dict[tuple[str, str], list[str]] | None:
    """The engine's file list per loader input of the roles; None when the engine does not answer."""
    loaders = sorted({(role["loader"]["class_type"], role["loader"]["input"]) for role in table if role.get("loader")})
    if not loaders:
        return {}
    client = _comfy_client_module.ComfyUIClient()
    lists: dict[tuple[str, str], list[str]] = {}

    async def read_all() -> None:
        for class_type, field in loaders:
            try:
                body = await client.object_info(class_type)
            except _comfy_client_module.ComfyClientError as exc:
                if getattr(exc, "http_status", None) == 404:  # the engine lacks this loader: nothing it lists
                    lists[(class_type, field)] = []
                    continue
                raise
            info = body.get(class_type) if isinstance(body, dict) else None
            inputs = (info or {}).get("input") if isinstance(info, dict) else None
            spec = None
            for group in ("required", "optional"):
                if isinstance(inputs, dict) and isinstance(inputs.get(group), dict) and field in inputs[group]:
                    spec = inputs[group][field]
            values: Any = []
            if isinstance(spec, list) and spec:
                values = spec[0] if isinstance(spec[0], list) else (spec[1].get("options") or [] if len(spec) > 1 and isinstance(spec[1], dict) else [])
            lists[(class_type, field)] = [value for value in values if isinstance(value, str)][:4096]

    try:
        await asyncio.wait_for(read_all(), _MODEL_CHOICES_ENGINE_SECONDS)
    except Exception:  # noqa: BLE001 - an engine that does not answer leaves the folders as the list
        return None
    return lists


def _model_choices_answer(target_id: str, table: list[dict[str, Any]], live: dict[tuple[str, str], list[str]] | None,
                          every_role: list[dict[str, Any]]) -> dict[str, Any]:
    mc = _model_choice_module
    rows = []
    for role in table:
        loader = role.get("loader") or {}
        engine = live.get((loader.get("class_type"), loader.get("input"))) if live is not None and loader else None
        files = mc.candidates(role, live=engine, root=None)
        groups: dict[str, list[dict[str, Any]]] = {"fits": [], "does_not_fit": [], "unchecked": []}
        for row in files[:_MODEL_CHOICES_MAX_FILES]:
            answer = mc.check(role, row["name"])
            entry = {"name": row["name"], "sources": row["sources"], "reason": answer["reason"]}
            if answer["state"] != "does_not_fit":
                notes = mc.lora_notes(target_id, role, row["name"], every_role)  # a fixed LoRA is another role
                if notes:
                    entry["notes"] = notes
            groups[answer["state"]].append(entry)
        present = any(mc._norm(row["name"]) == mc._norm(role["default"]) for row in files)
        rows.append({
            "role": role["role"], "label": role["label"], "folder": role["folder"], "default": role["default"],
            "default_present": present, **groups,
            **({"cut": len(files) - _MODEL_CHOICES_MAX_FILES} if len(files) > _MODEL_CHOICES_MAX_FILES else {}),
        })
    return {"schema": mc.SCHEMA, "target_id": target_id, "engine": "unreachable" if live is None else "ready",
            "roles": rows,
            "note": "Nothing is switched by this read. A file under does_not_fit is refused before a run with the reason "
                    "shown; a file under unchecked is offered, its layout could not be compared."}


@model_choices_router.post("/models/choices")
async def model_choices(request: ModelChoicesRequest) -> Any:
    """Each model role of a target with the files that fit it, the files that do not and why, and the default."""
    mc = _model_choice_module
    try:
        every_role = await asyncio.to_thread(mc.roles, request.target_id)
        table = [mc.find_role(every_role, request.role)] if request.role is not None else every_role
    except mc.ModelChoiceError as exc:
        return JSONResponse(status_code=404, content={"error": {"code": exc.code, "message": str(exc)}})
    if not table:
        return {"schema": mc.SCHEMA, "target_id": request.target_id, "engine": None, "roles": [],
                "note": f"{request.target_id} loads no model file Continuo can offer a choice for"}
    live = await _model_choices_live(table)
    try:
        return await asyncio.to_thread(_model_choices_answer, request.target_id, table, live, every_role)
    except ValueError as exc:
        if getattr(exc, "comfy_folder_setting", False):  # a saved folder that cannot be used, the fact
            return JSONResponse(status_code=409, content={"error": {"code": "comfy_folder_invalid", "message": str(exc)}})
        return JSONResponse(status_code=503, content={"error": {"code": "model_choices_unavailable", "message": "The model files cannot be read now"}})
    except Exception:  # noqa: BLE001 - finite answer, never a path
        return JSONResponse(status_code=503, content={"error": {"code": "model_choices_unavailable", "message": "The model files cannot be read now"}})


router.include_router(model_choices_router)
