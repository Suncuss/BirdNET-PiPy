"""Offline coordinates-to-timezone lookup.

Kept free of core/config imports: the settings loader calls it while
config.settings may still be initializing (an invalid saved timezone is
repaired from the coordinates), so nothing here may import the runtime.

Also runs as a standalone script (``python -I timezone_lookup.py``, [lat, lon]
on stdin, zone on stdout, both JSON): see lookup_timezone_in_child.
"""
import json
import logging
import subprocess
import sys

logger = logging.getLogger(__name__)

# Leaves time for the in-process fallback within the frontend's 15s request
# timeout.
CHILD_TIMEOUT_SECONDS = 8


def _find_timezone(lat: float, lon: float) -> str | None:
    """IANA timezone, or None if no zone covers the point. Raises on failure."""
    from tzfpy import get_tz
    for dlat, dlon in ((0, 0), (0.1, 0), (-0.1, 0), (0, 0.1), (0, -0.1)):
        timezone = get_tz(lon + dlon, lat + dlat)  # tzfpy takes lng first
        if timezone:
            logger.info(f"Resolved timezone: {timezone}")
            return timezone
    logger.warning(f"No timezone found for ({lat}, {lon})")
    return None


def get_timezone_for_location(lat: float, lon: float) -> str | None:
    """Offline timezone lookup. Returns IANA timezone or None on failure.

    tzfpy's simplified polygons leave rare hairline gaps at zone borders
    (and at exactly ±180° longitude) where lookup returns nothing; retrying
    a few km to each side recovers a point sitting in such a gap. The import
    stays deferred so only the location-save path ever pays for it.
    """
    try:
        return _find_timezone(lat, lon)
    except Exception as e:
        logger.error(f"Timezone lookup failed: {e}")
        return None


def lookup_timezone_in_child(lat: float, lon: float) -> str | None:
    """get_timezone_for_location, without keeping its memory.

    tzfpy never frees the ~50MB of map data its first lookup loads, which a
    small Pi would carry in the API until the next restart.

    Only for request handlers. Waiting for a child yields to other greenlets,
    which can deadlock where the settings loader repairs a timezone (under a
    logging handler's native lock, or on the DB thread).
    """
    try:
        child = subprocess.run(
            [sys.executable, '-I', __file__],
            input=json.dumps([lat, lon]),  # not argv: other users could read it
            capture_output=True, text=True, check=True, timeout=CHILD_TIMEOUT_SECONDS,
        )
        timezone = json.loads(child.stdout)
    except (OSError, subprocess.SubprocessError, ValueError) as e:
        logger.warning(f"Timezone lookup process failed ({type(e).__name__}); looking up in-process")
        return get_timezone_for_location(lat, lon)
    logger.info(f"Resolved timezone: {timezone}")
    return timezone


if __name__ == '__main__':
    # An error must exit non-zero: a null answer means "no zone here".
    print(json.dumps(_find_timezone(*json.load(sys.stdin))))
