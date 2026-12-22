"""Bird image sourcing: Wikimedia lookups, custom uploads, and choice sidecars.

The building blocks behind a species' picture: the Wikimedia lookups (the
Wikipedia lead image for a species' default picture, Commons search for the
candidate picker), single-flight dedup and a global concurrency cap for
those upstream calls, the on-disk custom image files, and the per-species
"which Wikimedia image did the owner pick" sidecar JSONs. core.bird_photo_store
turns these into the one picture the station serves; the routes in
core/routes/images.py stay thin.
"""
import json
import os
import re
import threading
import time
from urllib.parse import urlparse

import requests

from config.settings import CUSTOM_BIRD_IMAGES_DIR
from core.logging_config import get_logger
from model_service.label_utils import resolve_to_scientific_name
from version import DISPLAY_NAME, __version__

logger = get_logger(__name__)

# In-memory cache of candidate lists, keyed by (species, limit)
image_cache = {}
_image_cache_lock = threading.Lock()  # hub-only: Wikimedia fetches run in request greenlets, never the DB lane
CACHE_EXPIRATION = 172800  # Cache expiration time in seconds (48 hours)
MAX_CACHE_SIZE = 1000  # Maximum number of cached entries

# Single-flight coordination for Wikimedia lookups. These deliberately do NOT
# go through db_executor: that is a single SQLite lane, and a slow external
# HTTP call there would block unrelated database work. The HTTP runs inline in
# the request greenlet (under gevent, socket waits yield the event loop); this
# map only dedups concurrent misses for the same lookup so they share one
# upstream fetch instead of each hammering Wikimedia.
_wikimedia_inflight = {}
_wikimedia_inflight_lock = threading.Lock()  # hub-only: see above
_WIKIMEDIA_FETCH_TIMEOUT = 30  # default waiter cap; callers with longer lookups pass their own

# Global cap on concurrent upstream lookups across all species and viewers.
# Wikimedia's API etiquette asks for at most 3 in flight; the gallery loads
# several cards at once per tab, so the cap belongs here, not in the client.
_WIKIMEDIA_MAX_CONCURRENT = 3
_wikimedia_slots = threading.BoundedSemaphore(_WIKIMEDIA_MAX_CONCURRENT)  # hub-only: see _wikimedia_inflight_lock
_WIKIMEDIA_SLOT_WAIT = 20  # give up queueing (503) well before followers' cap


def _cleanup_expired_cache():
    """Remove expired entries from image cache. Caller must hold _image_cache_lock."""
    current_time = time.time()
    expired_keys = [
        key for key, value in image_cache.items()
        if current_time - value['timestamp'] >= CACHE_EXPIRATION
    ]
    for key in expired_keys:
        del image_cache[key]
    if expired_keys:
        logger.debug("Cleaned up expired cache entries", extra={
            'removed_count': len(expired_keys)
        })


def get_cached_image(species_name, limit):
    cache_key = (species_name, limit)
    with _image_cache_lock:
        if cache_key in image_cache:
            cached_data = image_cache[cache_key]
            if time.time() - cached_data['timestamp'] < CACHE_EXPIRATION:
                logger.debug("Image cache hit", extra={
                    'species': species_name,
                    'limit': limit,
                    'age_seconds': int(time.time() - cached_data['timestamp'])
                })
                return cached_data['data']
    return None


def set_cached_image(species_name, data, limit):
    cache_key = (species_name, limit)
    with _image_cache_lock:
        # Periodically clean up expired entries when adding new ones
        if len(image_cache) >= MAX_CACHE_SIZE:
            _cleanup_expired_cache()
            # If still at max after cleanup, remove oldest entry
            if len(image_cache) >= MAX_CACHE_SIZE:
                oldest_key = min(image_cache, key=lambda k: image_cache[k]['timestamp'])
                del image_cache[oldest_key]

        image_cache[cache_key] = {
            'data': data,
            'timestamp': time.time()
        }

ALLOWED_IMAGE_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.gif'}
MAX_IMAGE_SIZE = 10 * 1024 * 1024  # 10MB
IMAGE_MAGIC_PREFIXES = (b'\xff\xd8\xff', b'\x89PNG', b'RIFF', b'GIF8')
IMAGE_CONTENT_TYPE_EXT = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
}


def _sanitize_species_filename(species_name):
    """Convert species name to a safe filename (spaces/special chars to underscores)."""
    sanitized = re.sub(r'[^\w\-]', '_', species_name)
    sanitized = re.sub(r'_+', '_', sanitized)
    return sanitized.strip('_')


def _get_custom_image_path(species_name):
    """Check if a custom image exists for the species. Returns (filepath, filename) or (None, None)."""
    sanitized = _sanitize_species_filename(species_name)
    for ext in ALLOWED_IMAGE_EXTENSIONS:
        filename = sanitized + ext
        filepath = os.path.join(CUSTOM_BIRD_IMAGES_DIR, filename)
        if os.path.exists(filepath):
            return filepath, filename
    return None, None


def _delete_custom_image(species_name):
    """Delete all custom images for species. Returns True if any were deleted."""
    sanitized = _sanitize_species_filename(species_name)
    deleted = False
    for ext in ALLOWED_IMAGE_EXTENSIONS:
        filepath = os.path.join(CUSTOM_BIRD_IMAGES_DIR, sanitized + ext)
        if os.path.exists(filepath):
            os.remove(filepath)
            deleted = True
    return deleted


CHOICE_SIDECAR_SUFFIX = '.choice.json'
SIDECAR_REQUIRED_KEYS = ('imageUrl', 'pageUrl', 'licenseType')
WIKIMEDIA_HOSTNAME_SUFFIX = '.wikimedia.org'


def _get_choice_sidecar_path(species_name):
    """Return the on-disk path for a species' Wikimedia-choice sidecar."""
    sanitized = _sanitize_species_filename(species_name)
    return os.path.join(CUSTOM_BIRD_IMAGES_DIR, sanitized + CHOICE_SIDECAR_SUFFIX)


def _load_choice_sidecar(species_name):
    """Load the Wikimedia-choice sidecar for a species. Returns dict or None on missing/corrupt."""
    path = _get_choice_sidecar_path(species_name)
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, json.JSONDecodeError) as e:
        logger.warning("Failed to load choice sidecar", extra={
            'species': species_name, 'error': str(e), 'path': path
        })
        return None

    if not isinstance(data, dict) or not all(k in data for k in SIDECAR_REQUIRED_KEYS):
        logger.warning("Choice sidecar missing required keys", extra={
            'species': species_name, 'path': path
        })
        return None
    return data


def _save_choice_sidecar(species_name, payload):
    """Atomically write a sidecar JSON for the species. Caller validates payload contents."""
    if not all(k in payload for k in SIDECAR_REQUIRED_KEYS):
        raise ValueError(f"Sidecar payload missing required keys: {SIDECAR_REQUIRED_KEYS}")
    os.makedirs(CUSTOM_BIRD_IMAGES_DIR, exist_ok=True)
    path = _get_choice_sidecar_path(species_name)
    tmp_path = path + '.tmp'
    with open(tmp_path, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)
    return path


def _delete_choice_sidecar(species_name):
    """Idempotently remove the sidecar. Returns True if a file was deleted."""
    path = _get_choice_sidecar_path(species_name)
    try:
        os.remove(path)
        return True
    except FileNotFoundError:
        return False


def _is_wikimedia_url(url):
    """Defense-in-depth check: only accept https URLs whose host is on wikimedia.org."""
    if not isinstance(url, str) or not url.startswith('https://'):
        return False
    try:
        host = (urlparse(url).hostname or '').lower()
    except ValueError:
        return False
    return host == 'wikimedia.org' or host.endswith(WIKIMEDIA_HOSTNAME_SUFFIX)


def _validate_image_magic_bytes(file_stream):
    """Validate that the file starts with known image magic bytes."""
    header = file_stream.read(4)
    file_stream.seek(0)
    return any(header[:len(m)] == m for m in IMAGE_MAGIC_PREFIXES)


WIKIMEDIA_TITLE_BLOCKLIST = re.compile(
    r'\b(eggs?|nests?|skeletons?|skulls?|bones?|feathers?|specimens?)\b',
    re.IGNORECASE,
)


# Wikimedia serves thumbnails only at standard widths (…, 330, 500, 960, …) and
# rounds other requests up, so ask for a standard one directly.
WIKIMEDIA_THUMB_WIDTH = 500


def _parse_wikimedia_imageinfo(file_title, image_info):
    """Convert a wikimedia imageinfo entry to a candidate dict (URL + attribution + license).

    `thumbUrl` is populated when imageinfo is queried with iiurlwidth — clients should
    prefer it over `imageUrl` for grid tiles to avoid downloading full-res originals.
    """
    extmetadata = image_info.get('extmetadata', {})
    candidate = {
        'fileTitle': file_title,
        'imageUrl': image_info.get('url'),
        'thumbUrl': image_info.get('thumburl') or image_info.get('url'),
        'pageUrl': f"https://commons.wikimedia.org/wiki/{file_title.replace(' ', '_')}",
        'licenseType': extmetadata.get('LicenseShortName', {}).get('value', 'Unknown License'),
        'authorName': 'Unknown Author',
        'authorUrl': None,
    }
    author_html = extmetadata.get('Artist', {}).get('value', 'Unknown Author')
    author_match = re.search(r'<a href="([^"]+)"[^>]*>([^<]+)</a>', author_html)
    if author_match:
        candidate['authorUrl'] = author_match.group(1)
        if candidate['authorUrl'].startswith('//'):
            candidate['authorUrl'] = 'https:' + candidate['authorUrl']
        candidate['authorName'] = author_match.group(2)
    else:
        candidate['authorName'] = re.sub('<[^<]+?>', '', author_html)
    return candidate


def _wikimedia_error(message, status, retry_after=None):
    """Structured failure for a Wikimedia lookup so callers can map it to an
    HTTP status (and surface Retry-After on 429) instead of guessing from a
    free-text string."""
    return {'message': message, 'status': status, 'retry_after': retry_after}


def _parse_retry_after(response):
    """Return Retry-After seconds as a float, or None if absent/unparseable."""
    raw = response.headers.get('Retry-After') if response is not None else None
    if raw and raw.strip().isdigit():
        return float(raw.strip())
    return None


COMMONS_API_URL = "https://commons.wikimedia.org/w/api.php"
WIKIPEDIA_API_URL = "https://en.wikipedia.org/w/api.php"

# Commons search sheds load by answering HTTP 200 with this error code
# ("Search is currently too busy"). It is transient, so it maps to 503 and the
# search gets one more try after a short pause.
SEARCH_BUSY_CODE = 'cirrussearch-too-busy-error'
_SEARCH_ATTEMPTS = 2
_SEARCH_BUSY_RETRY_DELAY = 1.0

class WikimediaApiError(Exception):
    """An error payload the MediaWiki API returned inside an HTTP 200."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def _request_headers():
    # Wikimedia requires a meaningful User-Agent with contact info (enforced
    # since 2024). The contact URL keeps us in the 200 req/min tier instead of
    # the 10 req/min "unidentified" tier.
    # Per Wikimedia policy: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy
    return {
        'User-Agent': (
            f'{DISPLAY_NAME}/{__version__} '
            f'(+https://github.com/Suncuss/BirdNET-PiPy) '
            f'python-requests/{requests.__version__}'
        )
    }


def _api_get(url, params, headers, timeout):
    """GET a MediaWiki API URL and return its JSON, raising on an error payload."""
    response = requests.get(url, params=params, headers=headers, timeout=timeout)
    response.raise_for_status()
    payload = response.json()
    if 'error' in payload:
        raise WikimediaApiError(payload['error'].get('code', 'unknown'))
    return payload


def _search_file_titles(species_name, limit, headers):
    """Commons file-search for the species; titles in search order, blocklist applied."""
    params = {
        "action": "query",
        "format": "json",
        "list": "search",
        "srsearch": f"{species_name} filetype:bitmap -egg -skeleton",
        "srnamespace": "6",  # File namespace
        "srlimit": str(limit),
    }
    for attempt in range(_SEARCH_ATTEMPTS):
        try:
            payload = _api_get(COMMONS_API_URL, params, headers, timeout=10)
            break
        except WikimediaApiError as e:
            if e.code != SEARCH_BUSY_CODE or attempt == _SEARCH_ATTEMPTS - 1:
                raise
            time.sleep(_SEARCH_BUSY_RETRY_DELAY)

    search_results = payload.get('query', {}).get('search', [])
    # Server-side `-egg -skeleton` is best-effort; filter titles too.
    return [
        hit['title'] for hit in search_results
        if not WIKIMEDIA_TITLE_BLOCKLIST.search(hit['title'])
    ]


def _fetch_imageinfo(titles, headers, width=WIKIMEDIA_THUMB_WIDTH):
    """Commons imageinfo for file titles; candidates in the given order.

    `width` sets the thumbnail size behind each candidate's thumbUrl. Titles
    that are missing on Commons (or have no URL) are skipped.
    """
    payload = _api_get(
        COMMONS_API_URL,
        {
            "action": "query",
            "format": "json",
            "prop": "imageinfo",
            "iiprop": "url|extmetadata",
            "iiurlwidth": str(width),
            "titles": "|".join(titles),
        },
        headers,
        timeout=15,
    )
    query = payload.get('query', {})
    # The API reports a title it rewrote (e.g. underscores to spaces) under its
    # normalized form; map back so a lookup by the caller's spelling still hits.
    normalized = {n['from']: n['to'] for n in query.get('normalized', [])}

    # Pages are keyed by page-id; index by title to preserve the given order.
    title_to_info = {
        page['title']: page['imageinfo'][0]
        for page in query.get('pages', {}).values()
        if 'imageinfo' in page and page['imageinfo']
    }

    candidates = []
    for title in titles:
        canonical = normalized.get(title, title)
        info = title_to_info.get(canonical)
        if info is None or not info.get('url'):
            continue
        candidates.append(_parse_wikimedia_imageinfo(canonical, info))
    return candidates


def _lead_image_title(article_title, headers):
    """The File: title of an English Wikipedia article's lead image, or None.

    A direct title lookup (redirects followed, so a scientific name lands on
    the species article) — no search involved. PageImages only reports freely
    licensed images by default.
    """
    payload = _api_get(
        WIKIPEDIA_API_URL,
        {
            "action": "query",
            "format": "json",
            "titles": article_title,
            "redirects": "1",
            "prop": "pageimages",
            "piprop": "name",
        },
        headers,
        timeout=10,
    )
    for page in payload.get('query', {}).get('pages', {}).values():
        name = page.get('pageimage')
        if name:
            # Commons reports titles with spaces; match that so the imageinfo
            # result can be looked up by title.
            return 'File:' + name.replace('_', ' ')
    return None


# Everything a Wikimedia request can raise that upstream_error() understands.
UPSTREAM_ERRORS = (requests.RequestException, WikimediaApiError)


def upstream_error(exc):
    """Map an exception from a Wikimedia request to a _wikimedia_error() dict."""
    if isinstance(exc, WikimediaApiError):
        if exc.code == SEARCH_BUSY_CODE:
            return _wikimedia_error('Wikimedia search is busy, try again shortly', 503)
        return _wikimedia_error(f'Wikimedia API error: {exc.code}', 502)
    if isinstance(exc, requests.HTTPError):
        status = exc.response.status_code if exc.response is not None else 502
        if status == 429:
            return _wikimedia_error(
                'Rate limited by Wikimedia', 429, _parse_retry_after(exc.response)
            )
        return _wikimedia_error(f'Wikimedia returned HTTP {status}', 502)
    # Includes JSONDecodeError (subclass of RequestException) from the
    # empty-body responses Wikimedia serves during a rate-limit cooldown.
    return _wikimedia_error(f'Error fetching Wikimedia image: {exc}', 502)


def _do_fetch_wikimedia_candidates(species_name, limit, width=WIKIMEDIA_THUMB_WIDTH):
    """Perform the two-step Commons lookup (search + imageinfo).

    Returns (candidates_list, error_or_None) where error is a dict from
    _wikimedia_error(). Never raises — all failures become an error dict.
    """
    headers = _request_headers()
    try:
        titles = _search_file_titles(species_name, limit, headers)
        if not titles:
            return [], _wikimedia_error('No results found', 404)

        candidates = _fetch_imageinfo(titles, headers, width)
        if not candidates:
            return [], _wikimedia_error('No image info found', 502)
        return candidates, None
    except UPSTREAM_ERRORS as e:
        return [], upstream_error(e)


def lookup_default_photo(species_name, width):
    """A species' default picture: its Wikipedia lead image, else Commons search.

    The lead image is looked up by scientific name (falling back to the name
    as given when the label set doesn't know it) and never touches Commons
    search, which sheds load under pressure. Any miss or failure on that path
    falls through to the search. Returns (candidate_or_None, error_or_None);
    a 404 error means Wikimedia has no picture for the species.
    """
    headers = _request_headers()
    article = resolve_to_scientific_name(species_name) or species_name
    try:
        file_title = _lead_image_title(article, headers)
        if file_title:
            candidates = _fetch_imageinfo([file_title], headers, width)
            if candidates:
                return candidates[0], None
    except UPSTREAM_ERRORS as e:
        logger.debug("Lead image lookup failed, falling back to search", extra={
            'species': species_name, 'error': str(e)
        })
        lead_error = upstream_error(e)
    else:
        lead_error = None
    candidates, error = _do_fetch_wikimedia_candidates(species_name, 1, width)
    if error and error['status'] == 404 and lead_error:
        # Search found nothing but the lead lookup never answered: not a
        # definite "no picture", so don't let callers record it as one.
        error = lead_error
    return (candidates[0] if candidates else None), error


def lookup_file(file_title, width):
    """Commons imageinfo for one file.

    Returns (candidate, None); (None, None) when the file no longer exists on
    Commons; (None, error) when the lookup itself failed.
    """
    try:
        candidates = _fetch_imageinfo([file_title], _request_headers(), width)
    except UPSTREAM_ERRORS as e:
        return None, upstream_error(e)
    return (candidates[0] if candidates else None), None


IMAGE_TOO_LARGE = _wikimedia_error('Image from Wikimedia is too large', 502)


def download_image(url, max_bytes):
    """Download a Wikimedia image (e.g. a thumbnail from lookup_file).

    Returns (body, content_type, None), or (None, None, error) when the URL
    isn't Wikimedia's, the download fails, or the result isn't a usable image
    of at most `max_bytes` (stops reading once past it; that error is
    IMAGE_TOO_LARGE, so callers can try a smaller thumbnail).
    """
    if not _is_wikimedia_url(url):
        return None, None, _wikimedia_error(f'Not a Wikimedia URL: {url}', 502)
    try:
        with requests.get(url, headers=_request_headers(), timeout=20, stream=True) as response:
            response.raise_for_status()
            content_type = response.headers.get('Content-Type', '').split(';')[0].strip().lower()
            if content_type not in IMAGE_CONTENT_TYPE_EXT:
                return None, None, _wikimedia_error(f'Unusable image from Wikimedia ({content_type})', 502)
            body = bytearray()
            for chunk in response.iter_content(64 * 1024):
                body += chunk
                if len(body) > max_bytes:
                    return None, None, IMAGE_TOO_LARGE
    except UPSTREAM_ERRORS as e:
        return None, None, upstream_error(e)
    if not body.startswith(IMAGE_MAGIC_PREFIXES):
        return None, None, _wikimedia_error(f'Unusable image from Wikimedia ({content_type})', 502)
    return bytes(body), content_type, None


def _fetch_in_slot(fetch):
    """Run an upstream lookup inside a global concurrency slot."""
    if not _wikimedia_slots.acquire(timeout=_WIKIMEDIA_SLOT_WAIT):
        return None, _wikimedia_error('Wikimedia lookups busy, try again shortly', 503)
    try:
        return fetch()
    finally:
        _wikimedia_slots.release()


def run_single_flight(key, fetch, cached=lambda: None, wait=_WIKIMEDIA_FETCH_TIMEOUT):
    """Run an upstream lookup once for all concurrent callers sharing `key`.

    `fetch()` returns a (value, error_or_None) pair and runs inside a global
    concurrency slot; callers that arrive while it is in flight wait for its
    result instead of firing their own. `cached()` returns a ready pair (or
    None) and is checked before and again under the lock, so a flight that
    just finished isn't repeated. Followers give up after `wait` seconds.
    On failure the value is None.
    """
    hit = cached()
    if hit is not None:
        return hit

    with _wikimedia_inflight_lock:
        hit = cached()
        if hit is not None:
            return hit
        entry = _wikimedia_inflight.get(key)
        is_leader = entry is None
        if is_leader:
            entry = {'event': threading.Event(), 'result': None}
            _wikimedia_inflight[key] = entry

    if not is_leader:
        # Follower: wait for the leader's result rather than firing our own hit.
        if not entry['event'].wait(timeout=wait):
            return None, _wikimedia_error('Wikimedia lookup timed out', 504)
        return entry['result'] or (None, _wikimedia_error('Wikimedia lookup failed', 502))

    # Leader: do the fetch, then wake followers — always, so a crash can't
    # strand them waiting until the timeout.
    try:
        result = _fetch_in_slot(fetch)
    except Exception as e:  # defensive: fetches shouldn't raise, but never hang followers
        result = (None, _wikimedia_error(f'Wikimedia lookup failed: {e}', 502))
    with _wikimedia_inflight_lock:
        entry['result'] = result
        _wikimedia_inflight.pop(key, None)
    entry['event'].set()
    return result


def fetch_wikimedia_candidates(species_name, limit=8):
    """Fetch up to `limit` Wikimedia image candidates for a species.

    Returns (candidates_list, error_or_None); error is a _wikimedia_error()
    dict. The candidates list preserves Wikimedia search order (top-of-search
    first) and is empty on any failure. Successful lists are cached in memory.
    """
    def cached():
        hit = get_cached_image(species_name, limit=limit)
        return (hit, None) if hit is not None else None

    def fetch():
        candidates, error = _do_fetch_wikimedia_candidates(species_name, limit)
        if candidates:
            set_cached_image(species_name, candidates, limit=limit)
        return candidates, error

    candidates, error = run_single_flight(('candidates', species_name, limit), fetch, cached)
    return candidates or [], error
