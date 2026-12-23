"""Starting a live stream for a listener (core/stream_demand.py)."""
import time
from unittest.mock import patch

import pytest


@pytest.fixture
def demand():
    """Run start_requested_stream against scripted supervisor states.

    Each state is what one status read sees; the last one repeats. The
    supervisor takes the request (clears the flag) after ``taken_after`` polls.
    """
    from core import stream_demand

    def run(states, uri='/stream/source_0.mp3', updated_at=None, taken_after=0):
        remaining = list(states)
        pending = [True] * taken_after + [False]
        clock = [0.0]

        def read():
            state = remaining.pop(0) if len(remaining) > 1 else remaining[0]
            return {'updated_at': time.time() if updated_at is None else updated_at,
                    'sources': {'source_0': {'state': state}}}

        def sleep(seconds):
            clock[0] += seconds

        with patch.object(stream_demand, 'read_streaming_status', side_effect=read), \
             patch.object(stream_demand, 'write_flag') as write_flag, \
             patch.object(stream_demand, 'flag_exists',
                          side_effect=lambda _: pending.pop(0) if len(pending) > 1 else pending[0]), \
             patch.object(stream_demand.time, 'sleep', side_effect=sleep), \
             patch.object(stream_demand.time, 'monotonic', side_effect=lambda: clock[0]):
            stream_demand.start_requested_stream(uri)
        return [call.args[0] for call in write_flag.call_args_list], clock[0]

    return run


def test_waits_until_the_stream_is_up(demand):
    flags, waited = demand(['idle', 'idle', 'connecting', 'connecting', 'active'])
    assert flags == ['stream-source_0']
    assert waited == 0.75


def test_running_stream_is_requested_again_without_waiting(demand):
    # It may be about to stop: the request restarts its idle countdown
    assert demand(['active']) == (['stream-source_0'], 0)


def test_active_stream_is_not_trusted_until_the_request_is_taken(demand):
    # The supervisor was already stopping it as unused, then starts it again
    states = ['active', 'active', 'active', 'idle', 'connecting', 'active']
    assert demand(states, taken_after=2) == (['stream-source_0'], 1.0)


def test_supervisor_going_away_ends_the_wait(demand):
    assert demand(['idle', 'idle', None], taken_after=100) == (['stream-source_0'], 0.25)


def test_failed_stream_does_not_hold_the_listener(demand):
    assert demand(['idle', 'connecting', 'failed']) == (['stream-source_0'], 0.25)


def test_gives_up_on_a_stream_that_never_starts(demand):
    from core.stream_demand import START_TIMEOUT_SECONDS
    assert demand(['connecting']) == (['stream-source_0'], START_TIMEOUT_SECONDS)


@pytest.mark.parametrize('uri', [
    '', '/', '/api/settings', '/stream/', '/stream/source_7.mp3', '/stream/../source_0.mp3',
    '/stream/source_0.mp3/x', '/stream/other.mp3',
])
def test_ignores_anything_but_a_streamable_source(demand, uri):
    assert demand(['idle'], uri=uri) == ([], 0)


def test_accepts_a_cache_busting_query(demand):
    assert demand(['active'], uri='/stream/source_0.mp3?t=1')[0] == ['stream-source_0']


def test_does_not_wait_for_a_supervisor_that_is_not_running(demand):
    assert demand(['idle'], updated_at=0) == ([], 0)
