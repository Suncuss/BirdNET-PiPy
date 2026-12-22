"""Standalone eBird species code lookup.

Reads ``ebird_codes.json`` (a flat ``{sci_name: ebird_code}`` mapping) into
memory on first access. Kept separate from ``label_utils`` so the inference
server doesn't have to load the full multi-language species table just to
attach an eBird code to each detection (it does load it to match a user's
species lists, when any are set).
"""

import json
import logging
import sys

from core.native_lock import native_lock

logger = logging.getLogger(__name__)

_ebird_codes: dict[str, str] | None = None
# Only the model server loads the codes (tagging each detection). The lock is
# native like every shared lock in the codebase — a gevent-patched one can lose
# wakeups across threads (core/native_lock.py; test_native_locks enforces it).
# Unlike label_utils this module is not part of the Dockerfile asset-validation
# stage, so it may import core.
_loading_lock = native_lock()


def _ensure_loaded() -> None:
    """Load eBird codes on first access (thread-safe).

    The JSON parse and its log lines run outside _loading_lock (nothing
    that can log or block may run under a native lock); racing cold-start
    loaders publish first-wins.
    """
    global _ebird_codes
    if _ebird_codes is not None:
        return

    from config import settings

    codes: dict[str, str] = {}
    try:
        with open(settings.EBIRD_CODES_PATH, encoding='utf-8') as f:
            raw = json.load(f)
        for sci, code in raw.items():
            codes[sys.intern(sci)] = sys.intern(code)
        logger.info(
            "Loaded eBird codes",
            extra={'species_count': len(codes)},
        )
    except Exception:
        logger.exception(
            "Failed to load eBird codes from %s", settings.EBIRD_CODES_PATH
        )

    with _loading_lock:
        if _ebird_codes is None:
            _ebird_codes = codes


def get_ebird_code(sci_name: str) -> str | None:
    """Look up the eBird species code for a scientific name."""
    _ensure_loaded()
    return _ebird_codes.get(sci_name) or None
