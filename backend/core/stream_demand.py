"""Start a live stream when someone asks to play it.

The streaming supervisor (deployment/audio) encodes a source only while it has
listeners. nginx checks every listener with /api/auth/verify before connecting
them to Icecast; holding that check until the stream is up means any player
just sees a slower start, not a missing stream.
"""
import re
import time

from core.logging_config import get_logger
from core.settings_status import fresh, read_streaming_status
from core.update_service import flag_exists, write_flag

logger = get_logger(__name__)

# A busy Zero 2W took 11.5s to bring up a camera. nginx gives the check 60s.
START_TIMEOUT_SECONDS = 30
POLL_SECONDS = 0.25

_STREAM_URI = re.compile(r'/stream/(source_[0-9]+)\.mp3(?:\?|$)')


def _stream_state(source_id):
    status = read_streaming_status()
    if not fresh(status, time.time()):
        return None
    return (status.get('sources') or {}).get(source_id, {}).get('state')


def start_requested_stream(uri):
    """Ask for the stream behind a listener's URI and wait until it is up.

    Returns without waiting when the source isn't streamable or has failed:
    Icecast then answers 404, as for any missing stream.
    """
    match = _STREAM_URI.match(uri)
    # Only sources the supervisor reports, so a URI can't create stray flags
    if not match or _stream_state(match[1]) is None:
        return
    flag = f'stream-{match[1]}'
    try:
        write_flag(flag)
    except OSError as e:
        logger.warning("Could not request live stream", extra={'source_id': match[1], 'error': str(e)})
        return
    deadline = time.monotonic() + START_TIMEOUT_SECONDS
    while time.monotonic() < deadline:
        # The supervisor clears the flag as it takes the request. Until then
        # 'active' may describe a stream it is just stopping as unused.
        waiting = flag_exists(flag)
        state = _stream_state(match[1])
        if state is None or not (waiting or state in ('idle', 'connecting')):
            return
        time.sleep(POLL_SECONDS)
