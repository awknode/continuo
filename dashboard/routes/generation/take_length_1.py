from __future__ import annotations


# --- Take length (VID-214): what a video target renders for a wanted length -----------------------------------------
# POST /generation/take-length {target_id, seconds, aspect?, megapixels?} answers from the target's own rules: the
# length setting, the frames it renders, the frame rate, the canvas and the length it reports, plus the model's limit
# and a note in words (generation/take_length.py). The page's "Use as blockout" and Hermes (agent tool
# continuo_take_length) read the same answer, so no page holds one model's numbers. A new route rather than an
# extension of /generation/video-step/support: that check only takes whole seconds inside the range and refuses
# anything else, and it covers only the chain-capable targets; this read takes any wanted length on any target with
# a length setting. Rules come from the target's module where one renders it (H3 Frames and References, the H3
# continuations) and else from its workflow manifest's named frame rule; a target with neither answers that in words.
def _load_take_length_module() -> Any:
    spec = importlib.util.spec_from_file_location("film_suite_take_length", Path(__file__).with_name("generation") / "take_length.py")
    if spec is None or spec.loader is None:
        raise RuntimeError("The take length module is unavailable.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_take_length_module = _load_take_length_module()


class TakeLengthRequest(BaseModel):
    """Loose on purpose: a wrong number is a sentence in the answer, never a 422."""

    model_config = ConfigDict(extra="forbid")

    target_id: str = Field(min_length=1, max_length=120)
    seconds: Any = None
    aspect: str | None = Field(default=None, max_length=64)
    megapixels: Any = None


def _take_length_manifest(target_id: str) -> dict[str, Any] | None:
    path = _comfy_workflow_root() / target_id / "manifest.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _take_length_named_rules() -> dict[str, Any]:
    """The manifest frame rules the backend renders with, by name (one function each, never a copy)."""
    align = _comfy_provider_module._round_fps_then_align_modulo
    return {"round_fps_then_align_modulo": lambda seconds, fps, rule: align(
        seconds, fps=fps, minimum_frames=int(rule["minimum_frames"]), modulus=int(rule["modulus"]), remainder=int(rule["remainder"]))}


def _take_length_answer(body: Mapping[str, Any]) -> dict[str, Any]:
    return _take_length_module.read(_generation_registry.catalog(), body, manifest_of=_take_length_manifest,
                                    h3c=_h3c_module, h3x=_h3x_module, named=_take_length_named_rules())


@router.post("/generation/take-length")
async def generation_take_length(request: TakeLengthRequest) -> dict[str, Any]:
    """The take a wanted length becomes on one target: setting, frames, fps, canvas, reported length, limit, note."""
    try:
        return await asyncio.to_thread(_take_length_answer, request.model_dump())
    except Exception:  # noqa: BLE001 - finite plugin boundary
        return {"error": {"code": "take_length_unavailable", "message": "The take length cannot be worked out now.", "retryable": True}}