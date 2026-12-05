"""The Hermes core FLUX tool (``tools.flux3_video_tool``) behind the paid FLUX 3 managed path.

It lived in Hermes core as a BFL promo tool and was removed upstream (migration v39, core 76e306c4). Probe for the
module first: when it is genuinely ABSENT, ``core_module()`` answers ``None`` and the loader hands out its truthful
"unavailable" stand-in; when it is PRESENT, import it normally and let any initialization error propagate rather than
masking a broken real integration. Moved here from ``routes/shared/bootstrap_1.py`` (w20-cat, catalog rule 9: no
private core import outside ``paid/``).
"""
from __future__ import annotations

import importlib.util
from typing import Any


def core_module() -> Any | None:
    if importlib.util.find_spec("tools.flux3_video_tool") is None:
        return None
    from tools import flux3_video_tool  # type: ignore[attr-defined]
    return flux3_video_tool
