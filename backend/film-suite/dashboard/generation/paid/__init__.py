"""Paid providers (FLUX 3 managed via Nous Portal, Wan 3.0 via GMI Cloud, GPT Image via the Codex subscription).

Kept in the repository and in the local install; the catalog build (``scripts/build-catalog.py``) omits this whole
folder. Nothing outside it imports these modules directly: ``generation/paid_loader.py`` loads them when present and
hands out refusing stand-ins when absent. The product offers no paid target either way
(``registry.PAID_VIDEO_TARGETS_OFFERED = False``).
"""
