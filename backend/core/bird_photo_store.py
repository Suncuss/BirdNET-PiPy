"""The one picture the station shows for each species, kept on local disk.

Resolution order: the owner's custom upload, else their saved Wikimedia
choice (sidecar), else the default (Wikipedia lead image, Commons search as
fallback). A Wikimedia picture is fetched once — attribution plus a
PHOTO_WIDTH thumbnail — and kept under BIRD_PHOTO_CACHE_DIR, so the station
serves it itself: restarts, Wikimedia outages and link rot stop mattering,
and viewers' browsers never contact Wikimedia for it.

Each species has a JSON record next to its thumbnail. A record names the
saved choice it was built for (`choice`), so saving or clearing a choice
makes it stale and it is rebuilt on the next request. A saved choice that
has vanished from Commons is recorded as such and the default shown
instead, without retrying it on every request. A species Wikimedia has no
picture for gets a 'none' record, re-checked after NONE_RECHECK_SECONDS.
Transient failures are not recorded; they are remembered in memory for
FAILURE_BACKOFF_SECONDS so many viewers can't turn an outage into a stream
of upstream calls.

Callers pass `may_fetch` so a picture is only fetched for species the
station knows: the endpoints are public, and without it any name a visitor
typed would cost a lookup and a stored file.

The cache directory is derived data: deleting it just re-fetches.
"""
import json
import os
import threading
import time
import uuid

from config.settings import BIRD_PHOTO_CACHE_DIR
from core.bird_image_service import (
    IMAGE_CONTENT_TYPE_EXT,
    IMAGE_TOO_LARGE,
    _get_custom_image_path,
    _load_choice_sidecar,
    _sanitize_species_filename,
    download_image,
    lookup_default_photo,
    lookup_file,
    run_single_flight,
)
from core.logging_config import get_logger
from core.secure_file import atomic_write_private_bytes, atomic_write_private_json

logger = get_logger(__name__)

# Wikimedia serves standard thumbnail widths; 960 stays sharp in the details
# page on high-DPI screens (~170 KB for a typical photo).
PHOTO_WIDTH = 960
# Used when the PHOTO_WIDTH thumbnail is over MAX_PHOTO_BYTES: a PNG original
# gets PNG thumbnails, which can be many times the size of a JPEG.
FALLBACK_PHOTO_WIDTH = 500
RECORD_SCHEMA = 1
NONE_RECHECK_SECONDS = 7 * 24 * 3600
FAILURE_BACKOFF_SECONDS = 60
MAX_PHOTO_BYTES = 5 * 1024 * 1024
# A first build can queue for a lookup slot and then make several requests.
PHOTO_BUILD_WAIT = 60
ATTRIBUTION_KEYS = ('fileTitle', 'pageUrl', 'authorName', 'authorUrl', 'licenseType')

# (species, choice) -> (retry_at, error)
_recent_failures = {}
_recent_failures_lock = threading.Lock()  # hub-only: request greenlets only, never the DB lane


def _record_path(species_name):
    return os.path.join(BIRD_PHOTO_CACHE_DIR, _sanitize_species_filename(species_name) + '.json')


def _image_path(record):
    return os.path.join(BIRD_PHOTO_CACHE_DIR, record['file'])


def _load_record(species_name):
    path = _record_path(species_name)
    try:
        with open(path, encoding='utf-8') as f:
            record = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as e:
        logger.warning("Unreadable bird photo record", extra={'species': species_name, 'error': str(e)})
        return None
    if not isinstance(record, dict) or record.get('schemaVersion') != RECORD_SCHEMA:
        return None
    return record


def _save_record(species_name, record):
    record = {'schemaVersion': RECORD_SCHEMA, 'species': species_name, **record}
    old = _load_record(species_name)
    atomic_write_private_json(_record_path(species_name), record)
    # A new picture may have a different extension; drop the one it replaced.
    if old and old.get('file') and old['file'] != record.get('file'):
        try:
            os.remove(_image_path(old))
        except OSError:
            pass
    return record


def _record_is_current(record, species_name, choice):
    """True when `record` still describes what should be shown for the species."""
    if record is None or record.get('species') != species_name or record.get('choice') != choice:
        return False
    if record.get('status') == 'none':
        return time.time() - record.get('checkedAt', 0) < NONE_RECHECK_SECONDS
    return os.path.exists(_image_path(record))


def _build_record(species_name, choice):
    """Fetch the species' Wikimedia picture and store it. Returns (record, error)."""
    candidate = None
    source = 'default'
    if choice:
        candidate, error = lookup_file(choice, PHOTO_WIDTH)
        if error:
            return None, error
        if candidate:
            source = 'chosen'
        else:
            logger.info("Saved bird photo no longer on Wikimedia; showing the default", extra={
                'species': species_name, 'fileTitle': choice
            })

    if candidate is None:
        candidate, error = lookup_default_photo(species_name, PHOTO_WIDTH)
        if error and error['status'] == 404:
            return _save_record(species_name, {
                'status': 'none', 'choice': choice, 'checkedAt': time.time(),
            }), None
        if error:
            return None, error

    body, content_type, error = download_image(candidate['thumbUrl'], MAX_PHOTO_BYTES)
    if error is IMAGE_TOO_LARGE:
        smaller, lookup_error = lookup_file(candidate['fileTitle'], FALLBACK_PHOTO_WIDTH)
        if lookup_error:
            return None, lookup_error
        if smaller:
            candidate = smaller
            body, content_type, error = download_image(candidate['thumbUrl'], MAX_PHOTO_BYTES)
    if error:
        return None, error

    filename = _sanitize_species_filename(species_name) + IMAGE_CONTENT_TYPE_EXT[content_type]
    atomic_write_private_bytes(os.path.join(BIRD_PHOTO_CACHE_DIR, filename), body)
    return _save_record(species_name, {
        'status': 'ok',
        'source': source,
        'choice': choice,
        'file': filename,
        'contentType': content_type,
        # Changes whenever the picture does, so clients can cache the bytes forever.
        'version': uuid.uuid4().hex[:12],
        'imageUrl': candidate['imageUrl'],
        'thumbUrl': candidate['thumbUrl'],
        **{k: candidate.get(k) for k in ATTRIBUTION_KEYS},
        'fetchedAt': time.time(),
    }), None


def _recent_failure(key):
    with _recent_failures_lock:
        entry = _recent_failures.get(key)
        if entry and entry[0] > time.time():
            return entry[1]
        _recent_failures.pop(key, None)
    return None


def _remember_failure(key, error):
    now = time.time()
    with _recent_failures_lock:
        for stale in [k for k, (retry_at, _) in _recent_failures.items() if retry_at <= now]:
            del _recent_failures[stale]
        _recent_failures[key] = (now + FAILURE_BACKOFF_SECONDS, error)


def choice_title(sidecar):
    """The fileTitle a loaded choice sidecar names, or None."""
    return sidecar.get('fileTitle') if sidecar else None


def resolve_wikimedia_photo(species_name, choice, may_fetch):
    """The species' Wikimedia picture record for `choice` (the saved
    choice's fileTitle, see choice_title), else the default.

    Fetches and stores it on first use, unless `may_fetch()` says the station
    doesn't know the species (then 'none', not stored). Returns
    (record, error_or_None); the record's `status` is 'ok' or 'none'.
    """
    def cached():
        record = _load_record(species_name)
        return (record, None) if _record_is_current(record, species_name, choice) else None

    hit = cached()
    if hit:
        return hit

    failure_key = (species_name, choice)
    failure = _recent_failure(failure_key)
    if failure:
        return None, failure
    if not may_fetch():
        return {'status': 'none'}, None

    def fetch():
        record, error = _build_record(species_name, choice)
        if error:
            _remember_failure(failure_key, error)
        return record, error

    return run_single_flight(('photo', species_name, choice), fetch, cached, wait=PHOTO_BUILD_WAIT)


def resolve_photo(species_name, may_fetch):
    """What the station shows for a species. Returns (photo, error_or_None).

    `photo['source']` is 'custom', 'chosen', 'default' or 'none'. Except for
    'none' it carries `path` (the file to serve), `contentType` and `version`
    (changes with the picture); Wikimedia sources add the attribution keys.
    `hasSavedChoice` says whether the owner saved a Wikimedia choice.
    `may_fetch` as for resolve_wikimedia_photo.
    """
    sidecar = _load_choice_sidecar(species_name)
    has_saved_choice = sidecar is not None
    custom_path, _ = _get_custom_image_path(species_name)
    if custom_path:
        return {
            'source': 'custom',
            'path': custom_path,
            'contentType': None,  # send_file infers it from the extension
            'version': str(os.stat(custom_path).st_mtime_ns),
            'hasSavedChoice': has_saved_choice,
        }, None

    record, error = resolve_wikimedia_photo(species_name, choice_title(sidecar), may_fetch)
    if error:
        return None, error
    if record['status'] == 'none':
        return {'source': 'none', 'hasSavedChoice': has_saved_choice}, None
    return {
        'source': record['source'],
        'path': _image_path(record),
        'contentType': record['contentType'],
        'version': record['version'],
        'hasSavedChoice': has_saved_choice,
        **{k: record.get(k) for k in ATTRIBUTION_KEYS},
    }, None


def photo_candidate(record):
    """A stored Wikimedia record in the candidate-picker's shape, or None."""
    if not record or record.get('status') != 'ok':
        return None
    return {
        'imageUrl': record['imageUrl'],
        'thumbUrl': record['thumbUrl'],
        **{k: record.get(k) for k in ATTRIBUTION_KEYS},
    }
