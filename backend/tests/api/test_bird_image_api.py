"""Tests for custom bird image upload/serve/delete endpoints."""

import io
import json
import os
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

import pytest

# JPEG magic bytes (smallest valid JPEG header)
JPEG_HEADER = b'\xff\xd8\xff\xe0' + b'\x00' * 100
PNG_HEADER = b'\x89PNG' + b'\x00' * 100


class TestBirdImageUpload:
    """Test POST /api/bird/<species_name>/image endpoint."""

    @pytest.fixture
    def image_client(self):
        """Create a test client with temporary bird images directory."""
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()

    def test_upload_valid_jpeg(self, image_client):
        """Upload a valid JPEG image."""
        client, images_dir = image_client
        data = {'file': (io.BytesIO(JPEG_HEADER), 'bird.jpg')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 200
        assert response.get_json()['hasCustomImage'] is True

        # Verify file was saved
        assert os.path.exists(os.path.join(images_dir, 'American_Robin.jpg'))

    def test_upload_valid_png(self, image_client):
        """Upload a valid PNG image."""
        client, images_dir = image_client
        data = {'file': (io.BytesIO(PNG_HEADER), 'bird.png')}
        response = client.post(
            '/api/bird/House Sparrow/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 200
        assert os.path.exists(os.path.join(images_dir, 'House_Sparrow.png'))

    def test_upload_rejects_no_file(self, image_client):
        """Upload with no file field returns 400."""
        client, _ = image_client
        response = client.post(
            '/api/bird/American Robin/image',
            data={},
            content_type='multipart/form-data'
        )
        assert response.status_code == 400
        assert 'No file' in response.get_json()['error']

    def test_upload_rejects_empty_file(self, image_client):
        """Upload with empty file returns 400."""
        client, _ = image_client
        data = {'file': (io.BytesIO(b''), 'bird.jpg')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 400
        assert 'empty' in response.get_json()['error']

    def test_upload_rejects_invalid_extension(self, image_client):
        """Upload with non-image extension returns 400."""
        client, _ = image_client
        data = {'file': (io.BytesIO(b'not an image'), 'bird.txt')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 400
        assert 'Invalid file type' in response.get_json()['error']

    def test_upload_rejects_oversized_file(self, image_client):
        """Upload file > 10MB returns 400."""
        client, _ = image_client
        # Create data larger than 10MB with valid JPEG header
        large_data = JPEG_HEADER + b'\x00' * (11 * 1024 * 1024)
        data = {'file': (io.BytesIO(large_data), 'bird.jpg')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 400
        assert 'too large' in response.get_json()['error']

    def test_upload_rejects_wrong_magic_bytes(self, image_client):
        """Upload file with .jpg extension but non-image content returns 400."""
        client, _ = image_client
        data = {'file': (io.BytesIO(b'This is just text content!!!'), 'bird.jpg')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 400
        assert 'valid image' in response.get_json()['error']

    def test_upload_replaces_existing_different_extension(self, image_client):
        """Uploading a new image deletes old image with different extension."""
        client, images_dir = image_client

        # Upload PNG first
        data = {'file': (io.BytesIO(PNG_HEADER), 'bird.png')}
        client.post('/api/bird/American Robin/image', data=data, content_type='multipart/form-data')
        assert os.path.exists(os.path.join(images_dir, 'American_Robin.png'))

        # Upload JPEG (should replace PNG)
        data = {'file': (io.BytesIO(JPEG_HEADER), 'bird.jpg')}
        response = client.post('/api/bird/American Robin/image', data=data, content_type='multipart/form-data')
        assert response.status_code == 200

        # New file exists, old is gone
        assert os.path.exists(os.path.join(images_dir, 'American_Robin.jpg'))
        assert not os.path.exists(os.path.join(images_dir, 'American_Robin.png'))

    def test_upload_requires_auth_when_enabled(self, image_client):
        """Upload returns 401 when auth is enabled and not logged in."""
        client, _ = image_client

        # Enable auth
        client.post('/api/auth/setup',
                    data=json.dumps({'password': 'testpass123'}),
                    content_type='application/json')
        client.post('/api/auth/logout')

        # Try to upload - should fail
        data = {'file': (io.BytesIO(JPEG_HEADER), 'bird.jpg')}
        response = client.post(
            '/api/bird/American Robin/image',
            data=data,
            content_type='multipart/form-data'
        )
        assert response.status_code == 401


class TestBirdImageServe:
    """Test GET /api/bird/<species_name>/image endpoint."""

    @pytest.fixture
    def image_client_with_file(self):
        """Create a test client with a pre-existing bird image."""
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with open(os.path.join(images_dir, 'American_Robin.jpg'), 'wb') as f:
                    f.write(JPEG_HEADER)
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()

    def test_serve_existing_image(self, image_client_with_file):
        """Serving an existing custom image returns 200 with file content."""
        client, _ = image_client_with_file
        response = client.get('/api/bird/American Robin/image')
        assert response.status_code == 200
        assert len(response.data) > 0

    def test_serve_nonexistent_image_returns_404(self, image_client_with_file):
        """Serving a non-existent custom image returns 404."""
        client, _ = image_client_with_file
        response = client.get('/api/bird/Nonexistent Bird/image')
        assert response.status_code == 404


class TestBirdImageDelete:
    """Test DELETE /api/bird/<species_name>/image endpoint."""

    @pytest.fixture
    def image_client_with_file(self):
        """Create a test client with a pre-existing bird image."""
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with open(os.path.join(images_dir, 'American_Robin.jpg'), 'wb') as f:
                    f.write(JPEG_HEADER)
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()

    def test_delete_existing_image(self, image_client_with_file):
        """Deleting an existing image returns 200 and removes the file."""
        client, images_dir = image_client_with_file
        assert os.path.exists(os.path.join(images_dir, 'American_Robin.jpg'))

        response = client.delete('/api/bird/American Robin/image')
        assert response.status_code == 200
        assert response.get_json()['hasCustomImage'] is False
        assert not os.path.exists(os.path.join(images_dir, 'American_Robin.jpg'))

    def test_delete_nonexistent_is_idempotent(self, image_client_with_file):
        """Deleting a non-existent image still returns 200 (idempotent)."""
        client, _ = image_client_with_file
        response = client.delete('/api/bird/Nonexistent Bird/image')
        assert response.status_code == 200
        assert response.get_json()['hasCustomImage'] is False

    def test_delete_requires_auth_when_enabled(self, image_client_with_file):
        """Delete returns 401 when auth is enabled and not logged in."""
        client, _ = image_client_with_file

        # Enable auth
        client.post('/api/auth/setup',
                    data=json.dumps({'password': 'testpass123'}),
                    content_type='application/json')
        client.post('/api/auth/logout')

        response = client.delete('/api/bird/American Robin/image')
        assert response.status_code == 401


class TestFilenameSanitization:
    """Test filename sanitization for various species names."""

    def test_sanitize_basic_name(self):
        from core.bird_image_service import _sanitize_species_filename
        assert _sanitize_species_filename('American Robin') == 'American_Robin'

    def test_sanitize_apostrophe(self):
        from core.bird_image_service import _sanitize_species_filename
        assert _sanitize_species_filename("Cooper's Hawk") == 'Cooper_s_Hawk'

    def test_sanitize_special_chars(self):
        from core.bird_image_service import _sanitize_species_filename
        result = _sanitize_species_filename('Bird (subspecies) - variant')
        assert '..' not in result
        assert '/' not in result
        assert ' ' not in result

    def test_sanitize_multiple_spaces(self):
        from core.bird_image_service import _sanitize_species_filename
        result = _sanitize_species_filename('Some   Bird   Name')
        assert '__' not in result


def _imageinfo(url, *, thumburl=None, author='Unknown', license_name='CC0'):
    """Build a single Wikimedia imageinfo entry for tests. Keeps test bodies focused on intent."""
    entry = {
        'url': url,
        'extmetadata': {
            'LicenseShortName': {'value': license_name},
            'Artist': {'value': author},
        },
    }
    if thumburl is not None:
        entry['thumburl'] = thumburl
    return entry


def _fake_wikimedia_get(*, search_results, imageinfo_pages, capture=None):
    """Build a fake `requests.get` for Wikimedia API calls.

    `search_results` is the list assigned to `query.search`; `imageinfo_pages` is the
    `query.pages` dict. Pass a dict for `capture` to record the imageinfo call's params.
    """
    class _R:
        status_code = 200
        def __init__(self, payload): self._p = payload
        def raise_for_status(self): pass
        def json(self): return self._p

    def fake_get(url, params=None, headers=None, timeout=None):
        if params.get('list') == 'search':
            return _R({'query': {'search': search_results}})
        if capture is not None:
            capture['imageinfo_params'] = dict(params)
        return _R({'query': {'pages': imageinfo_pages}})
    return fake_get


def _make_client(tmpdir):
    """Build a test client wired to a tmp images dir; reused across the wikimedia-choice tests."""
    images_dir = os.path.join(tmpdir, 'bird_images')
    os.makedirs(images_dir, exist_ok=True)
    patches = (
        patch('core.auth.AUTH_CONFIG_DIR', tmpdir),
        patch('core.auth.AUTH_CONFIG_FILE', os.path.join(tmpdir, 'auth.json')),
        patch('core.auth.RESET_PASSWORD_FILE', os.path.join(tmpdir, 'RESET_PASSWORD')),
        patch('core.routes.images.CUSTOM_BIRD_IMAGES_DIR', images_dir),
        patch('core.bird_image_service.CUSTOM_BIRD_IMAGES_DIR', images_dir),
        patch('core.bird_photo_store.BIRD_PHOTO_CACHE_DIR', os.path.join(images_dir, 'photo_cache')),
        patch('core.api_infra.db_manager'),
        patch('core.api.socketio'),
    )
    for p in patches:
        p.start()
    from core.api import create_app
    app, _ = create_app()
    app.config['TESTING'] = True
    return app, images_dir, patches


class TestWikimediaCandidates:
    """Test GET /api/wikimedia_image/candidates."""

    @pytest.fixture
    def candidates_client(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            # No current photo unless a test says otherwise (keeps these off the network).
            no_photo = patch('core.routes.images.resolve_wikimedia_photo',
                             return_value=(None, {'message': 'x', 'status': 503, 'retry_after': None}))
            no_photo.start()
            patches = (*patches, no_photo)
            try:
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()
                # Clear the in-process Wikimedia cache between tests so cache-key
                # assertions and mocked fetches are deterministic.
                from core.bird_image_service import image_cache
                image_cache.clear()

    @patch('core.routes.images.fetch_wikimedia_candidates')
    def test_candidates_returns_list(self, mock_fetch, candidates_client):
        client, _ = candidates_client
        mock_fetch.return_value = ([
            {'fileTitle': 'File:A.jpg', 'imageUrl': 'https://upload.wikimedia.org/A.jpg',
             'pageUrl': 'https://commons.wikimedia.org/wiki/File:A.jpg',
             'authorName': 'Alice', 'authorUrl': 'https://example.com/a',
             'licenseType': 'CC BY 2.0'},
            {'fileTitle': 'File:B.jpg', 'imageUrl': 'https://upload.wikimedia.org/B.jpg',
             'pageUrl': 'https://commons.wikimedia.org/wiki/File:B.jpg',
             'authorName': 'Bob', 'authorUrl': None, 'licenseType': 'CC0'}
        ], None)

        response = client.get('/api/wikimedia_image/candidates',
                              query_string={'species': 'American Robin', 'limit': 8})
        assert response.status_code == 200
        body = response.get_json()
        assert body['species'] == 'American Robin'
        assert len(body['candidates']) == 2
        assert body['candidates'][0]['fileTitle'] == 'File:A.jpg'
        assert body['selectedFileTitle'] is None
        assert body['hasCustomImage'] is False
        mock_fetch.assert_called_once_with('American Robin', limit=8)

    @patch('core.routes.images.fetch_wikimedia_candidates')
    def test_candidates_clamps_limit(self, mock_fetch, candidates_client):
        client, _ = candidates_client
        mock_fetch.return_value = ([], None)
        client.get('/api/wikimedia_image/candidates',
                   query_string={'species': 'X', 'limit': '999'})
        # Limit clamped to 20 (upper bound).
        mock_fetch.assert_called_once_with('X', limit=20)

    @patch('core.routes.images.fetch_wikimedia_candidates')
    def test_candidates_includes_selected_file_title_from_sidecar(self, mock_fetch, candidates_client):
        client, images_dir = candidates_client
        sidecar_path = os.path.join(images_dir, 'American_Robin.choice.json')
        with open(sidecar_path, 'w') as f:
            json.dump({
                'imageUrl': 'https://upload.wikimedia.org/B.jpg',
                'pageUrl': 'https://commons.wikimedia.org/wiki/File:B.jpg',
                'licenseType': 'CC0',
                'fileTitle': 'File:B.jpg',
            }, f)
        mock_fetch.return_value = ([], None)

        response = client.get('/api/wikimedia_image/candidates',
                              query_string={'species': 'American Robin'})
        body = response.get_json()
        assert body['selectedFileTitle'] == 'File:B.jpg'

    def test_candidates_cache_key_is_per_limit(self, candidates_client):
        # Hit the real cache helpers (not a mocked fetcher).
        from core.bird_image_service import (
            get_cached_image,
            image_cache,
            set_cached_image,
        )
        image_cache.clear()
        set_cached_image('American Robin', [{'a': 1}], limit=1)
        set_cached_image('American Robin', [{'a': 1}, {'b': 2}], limit=8)
        assert len(get_cached_image('American Robin', limit=1)) == 1
        assert len(get_cached_image('American Robin', limit=8)) == 2
        # Different limits must not collide.
        assert get_cached_image('American Robin', limit=4) is None

    def test_candidates_filters_egg_skeleton_titles(self, candidates_client):
        # End-to-end through fetch_wikimedia_candidates with a mocked requests.get.
        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        fake = _fake_wikimedia_get(
            search_results=[
                {'title': 'File:Robin.jpg'},
                {'title': 'File:Robin egg.jpg'},  # filtered by title regex
                {'title': 'File:Robin skeleton.jpg'},  # filtered
                {'title': 'File:Another robin.jpg'},
            ],
            imageinfo_pages={
                '1': {'title': 'File:Robin.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/Robin.jpg', author='A')]},
                '2': {'title': 'File:Another robin.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/Another.jpg', author='B')]},
            },
        )
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = api_module.fetch_wikimedia_candidates('Robin', limit=8)
        assert err is None
        assert [c['fileTitle'] for c in cands] == ['File:Robin.jpg', 'File:Another robin.jpg']

    def test_candidates_preserve_search_order_after_batched_imageinfo(self, candidates_client):
        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        # imageinfo pages keyed by page-id, returned out of search order.
        fake = _fake_wikimedia_get(
            search_results=[{'title': 'File:First.jpg'}, {'title': 'File:Second.jpg'}],
            imageinfo_pages={
                '99': {'title': 'File:Second.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/2.jpg', author='B')]},
                '1': {'title': 'File:First.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/1.jpg', author='A')]},
            },
        )
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = api_module.fetch_wikimedia_candidates('Robin', limit=8)
        assert err is None
        assert [c['fileTitle'] for c in cands] == ['File:First.jpg', 'File:Second.jpg']

    def test_candidates_request_thumbnail_url_and_expose_it(self, candidates_client):
        """imageinfo call sets iiurlwidth and the returned thumburl flows into thumbUrl."""
        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        captured = {}
        fake = _fake_wikimedia_get(
            search_results=[{'title': 'File:Robin.jpg'}],
            imageinfo_pages={
                '1': {'title': 'File:Robin.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/Robin_full.jpg',
                    thumburl='https://upload.wikimedia.org/thumb/Robin_400.jpg',
                    author='A')]},
            },
            capture=captured,
        )
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = api_module.fetch_wikimedia_candidates('Robin', limit=8)

        assert err is None
        assert captured['imageinfo_params'].get('iiurlwidth') == str(api_module.WIKIMEDIA_THUMB_WIDTH)
        assert cands[0]['thumbUrl'] == 'https://upload.wikimedia.org/thumb/Robin_400.jpg'
        assert cands[0]['imageUrl'] == 'https://upload.wikimedia.org/Robin_full.jpg'

    def test_candidates_thumbUrl_falls_back_to_imageUrl_when_missing(self, candidates_client):
        """Older or partial Wikimedia responses without `thumburl` should still be usable."""
        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        fake = _fake_wikimedia_get(
            search_results=[{'title': 'File:NoThumb.jpg'}],
            imageinfo_pages={
                '1': {'title': 'File:NoThumb.jpg', 'imageinfo': [_imageinfo(
                    'https://upload.wikimedia.org/NoThumb.jpg', author='A')]},
            },
        )
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = api_module.fetch_wikimedia_candidates('NoThumb', limit=8)

        assert err is None
        assert cands[0]['thumbUrl'] == cands[0]['imageUrl']

    def test_user_agent_carries_contact_url(self, candidates_client):
        """Wikimedia requests send a compliant UA with a contact URL (200/min tier)."""
        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        captured = {}

        class _R:
            status_code = 200
            def raise_for_status(self): pass
            def json(self): return {'query': {'search': []}}

        def fake_get(url, params=None, headers=None, timeout=None):
            captured['ua'] = (headers or {}).get('User-Agent', '')
            return _R()

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            api_module.fetch_wikimedia_candidates('Robin', limit=1)

        assert captured['ua'].startswith('BirdNET-PiPy/')
        assert 'https://github.com/Suncuss/BirdNET-PiPy' in captured['ua']

    def test_candidates_surfaces_429_with_retry_after(self, candidates_client):
        """A 429 from Wikimedia becomes a structured error with status + Retry-After."""
        import requests as _requests

        from core import bird_image_service as api_module
        api_module.image_cache.clear()

        class _Resp429:
            status_code = 429
            headers = {'Retry-After': '42'}

        def fake_get(url, params=None, headers=None, timeout=None):
            err = _requests.HTTPError('429 Too Many Requests')
            err.response = _Resp429()
            raise err

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            cands, err = api_module.fetch_wikimedia_candidates('Robin', limit=8)
        assert cands == []
        assert err['status'] == 429
        assert err['retry_after'] == 42.0

    def test_concurrent_misses_share_one_upstream_fetch(self, candidates_client):
        """Single-flight: two concurrent cache-misses for the same key do one fetch."""
        import threading as _threading
        import time as _time

        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        api_module._wikimedia_inflight.clear()

        search_calls = {'n': 0}
        leader_in_flight = _threading.Event()
        release = _threading.Event()

        class _R:
            status_code = 200
            def __init__(self, payload): self._p = payload
            def raise_for_status(self): pass
            def json(self): return self._p

        def fake_get(url, params=None, headers=None, timeout=None):
            if params.get('list') == 'search':
                search_calls['n'] += 1
                leader_in_flight.set()
                release.wait(timeout=5)  # hold the leader so the follower arrives
                return _R({'query': {'search': [{'title': 'File:Robin.jpg'}]}})
            return _R({'query': {'pages': {'1': {
                'title': 'File:Robin.jpg',
                'imageinfo': [_imageinfo('https://upload.wikimedia.org/Robin.jpg')],
            }}}})

        results = {}
        def worker(name):
            results[name] = api_module.fetch_wikimedia_candidates('Robin', limit=8)

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            leader = _threading.Thread(target=worker, args=('leader',))
            leader.start()
            assert leader_in_flight.wait(timeout=5)  # leader now owns the in-flight slot
            follower = _threading.Thread(target=worker, args=('follower',))
            follower.start()
            _time.sleep(0.2)  # let the follower reach the wait()
            release.set()
            leader.join(timeout=5)
            follower.join(timeout=5)

        assert search_calls['n'] == 1  # follower did NOT hit upstream
        assert results['leader'][1] is None and results['follower'][1] is None
        assert results['leader'][0] == results['follower'][0]

    def test_distinct_species_lookups_capped_at_three_in_flight(self, candidates_client):
        """The gallery loads several cards at once; upstream concurrency stays <= 3."""
        import threading as _threading
        import time as _time

        from core import bird_image_service as api_module
        api_module.image_cache.clear()
        api_module._wikimedia_inflight.clear()

        state = {'active': 0, 'peak': 0}
        state_lock = _threading.Lock()
        upstream = _fake_wikimedia_get(
            search_results=[{'title': 'File:Bird.jpg'}],
            imageinfo_pages={'1': {
                'title': 'File:Bird.jpg',
                'imageinfo': [_imageinfo('https://upload.wikimedia.org/Bird.jpg')],
            }},
        )

        def fake_get(*args, **kwargs):
            with state_lock:
                state['active'] += 1
                state['peak'] = max(state['peak'], state['active'])
            _time.sleep(0.05)
            with state_lock:
                state['active'] -= 1
            return upstream(*args, **kwargs)

        results = {}
        def worker(name):
            results[name] = api_module.fetch_wikimedia_candidates(name, limit=1)

        names = [f'Species {i}' for i in range(8)]
        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            threads = [_threading.Thread(target=worker, args=(n,)) for n in names]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=10)

        assert state['peak'] <= 3
        assert all(results[n][1] is None and results[n][0] for n in names)


class TestWikimediaChoiceSidecar:
    """Test GET|PUT|DELETE /api/bird/<name>/wikimedia_choice."""

    @pytest.fixture
    def choice_client(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()

    def test_put_creates_sidecar(self, choice_client):
        client, images_dir = choice_client
        payload = {
            'fileTitle': 'File:Robin.jpg',
            'imageUrl': 'https://upload.wikimedia.org/Robin.jpg',
            'thumbUrl': 'https://upload.wikimedia.org/thumb/Robin_400.jpg',
            'pageUrl': 'https://commons.wikimedia.org/wiki/File:Robin.jpg',
            'authorName': 'Alice',
            'authorUrl': 'https://example.com/a',
            'licenseType': 'CC BY 2.0'
        }
        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps(payload),
            content_type='application/json',
        )
        assert response.status_code == 200
        body = response.get_json()
        assert body['fileTitle'] == 'File:Robin.jpg'
        assert body['source'] == 'wikimedia'
        assert body['schemaVersion'] == 2
        assert body['thumbUrl'] == 'https://upload.wikimedia.org/thumb/Robin_400.jpg'
        assert 'savedAt' in body
        assert os.path.exists(os.path.join(images_dir, 'American_Robin.choice.json'))

    def test_put_defaults_thumb_to_image_when_omitted(self, choice_client):
        """Older clients that send no thumbUrl get thumbUrl == imageUrl stored."""
        client, _ = choice_client
        payload = {
            'fileTitle': 'File:Robin.jpg',
            'imageUrl': 'https://upload.wikimedia.org/Robin.jpg',
            'pageUrl': 'https://commons.wikimedia.org/wiki/File:Robin.jpg',
            'authorName': 'Alice',
            'authorUrl': None,
            'licenseType': 'CC BY 2.0'
        }
        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps(payload),
            content_type='application/json',
        )
        assert response.status_code == 200
        assert response.get_json()['thumbUrl'] == 'https://upload.wikimedia.org/Robin.jpg'

    def test_put_rejects_non_wikimedia_thumb_url(self, choice_client):
        client, _ = choice_client
        payload = {
            'fileTitle': 'File:Robin.jpg',
            'imageUrl': 'https://upload.wikimedia.org/Robin.jpg',
            'thumbUrl': 'https://evil.example.com/thumb.jpg',
            'pageUrl': 'https://commons.wikimedia.org/wiki/File:Robin.jpg',
            'authorName': 'Alice',
            'authorUrl': None,
            'licenseType': 'CC BY 2.0'
        }
        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps(payload),
            content_type='application/json',
        )
        assert response.status_code == 400

    def test_put_rejects_non_wikimedia_url(self, choice_client):
        client, _ = choice_client
        payload = {
            'fileTitle': 'File:Bad.jpg',
            'imageUrl': 'https://evil.example.com/bad.jpg',
            'pageUrl': 'https://commons.wikimedia.org/wiki/File:Bad.jpg',
            'authorName': 'Hacker',
            'authorUrl': None,
            'licenseType': 'CC0'
        }
        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps(payload),
            content_type='application/json',
        )
        assert response.status_code == 400
        assert 'wikimedia.org' in response.get_json()['error']

    def test_put_rejects_missing_keys(self, choice_client):
        client, _ = choice_client
        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps({'fileTitle': 'File:Robin.jpg'}),
            content_type='application/json',
        )
        assert response.status_code == 400
        assert 'Missing keys' in response.get_json()['error']

    def test_put_requires_auth_when_enabled(self, choice_client):
        client, _ = choice_client
        client.post('/api/auth/setup',
                    data=json.dumps({'password': 'testpass123'}),
                    content_type='application/json')
        client.post('/api/auth/logout')

        response = client.put(
            '/api/bird/American Robin/wikimedia_choice',
            data=json.dumps({
                'fileTitle': 'File:Robin.jpg',
                'imageUrl': 'https://upload.wikimedia.org/Robin.jpg',
                'pageUrl': 'https://commons.wikimedia.org/wiki/File:Robin.jpg',
                'authorName': 'A', 'authorUrl': None, 'licenseType': 'CC0'
            }),
            content_type='application/json',
        )
        assert response.status_code == 401

    def test_delete_is_idempotent(self, choice_client):
        client, images_dir = choice_client
        # Create a sidecar
        with open(os.path.join(images_dir, 'American_Robin.choice.json'), 'w') as f:
            json.dump({
                'imageUrl': 'https://upload.wikimedia.org/x.jpg',
                'pageUrl': 'https://commons.wikimedia.org/wiki/File:X.jpg',
                'licenseType': 'CC0'
            }, f)
        r1 = client.delete('/api/bird/American Robin/wikimedia_choice')
        assert r1.status_code == 200
        # Second call: file already gone, still 200.
        r2 = client.delete('/api/bird/American Robin/wikimedia_choice')
        assert r2.status_code == 200

    def test_delete_requires_auth_when_enabled(self, choice_client):
        client, _ = choice_client
        client.post('/api/auth/setup',
                    data=json.dumps({'password': 'testpass123'}),
                    content_type='application/json')
        client.post('/api/auth/logout')
        response = client.delete('/api/bird/American Robin/wikimedia_choice')
        assert response.status_code == 401


class TestSidecarUntouchedByImageMutations:
    """POST and DELETE on /image must leave a sidecar in place (precedence: custom > sidecar > default)."""

    @pytest.fixture
    def both_client(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with app.test_client() as client:
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()

    def _write_sidecar(self, images_dir, name='American_Robin'):
        path = os.path.join(images_dir, f'{name}.choice.json')
        with open(path, 'w') as f:
            json.dump({
                'imageUrl': 'https://upload.wikimedia.org/x.jpg',
                'pageUrl': 'https://commons.wikimedia.org/wiki/File:X.jpg',
                'licenseType': 'CC0'
            }, f)
        return path

    def test_upload_does_not_delete_sidecar(self, both_client):
        client, images_dir = both_client
        sidecar = self._write_sidecar(images_dir)

        data = {'file': (io.BytesIO(JPEG_HEADER), 'bird.jpg')}
        response = client.post('/api/bird/American Robin/image',
                               data=data, content_type='multipart/form-data')
        assert response.status_code == 200
        assert os.path.exists(sidecar)

    def test_delete_image_does_not_delete_sidecar(self, both_client):
        client, images_dir = both_client
        # Set up both a custom file and a sidecar.
        with open(os.path.join(images_dir, 'American_Robin.jpg'), 'wb') as f:
            f.write(JPEG_HEADER)
        sidecar = self._write_sidecar(images_dir)

        response = client.delete('/api/bird/American Robin/image')
        assert response.status_code == 200
        assert os.path.exists(sidecar)


class _JsonResponse:
    status_code = 200

    def __init__(self, payload):
        self._p = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self._p


_BUSY = {'error': {'code': 'cirrussearch-too-busy-error', 'info': 'Search is currently too busy.'}}


class _BytesResponse:
    def __init__(self, content, content_type='image/jpeg', status_code=200):
        self.content = content
        self.headers = {'Content-Type': content_type}
        self.status_code = status_code
        self.bytes_read = 0

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def iter_content(self, chunk_size):
        for i in range(0, len(self.content), chunk_size):
            chunk = self.content[i:i + chunk_size]
            self.bytes_read += len(chunk)
            yield chunk

    def raise_for_status(self):
        if self.status_code >= 400:
            import requests as _requests
            err = _requests.HTTPError(f'{self.status_code}')
            err.response = self
            raise err


def _fake_upstream(*, lead=None, commons_titles=(), search_titles=(), search_payloads=None,
                   calls=None, download=None):
    """Fake `requests.get` routing the Wikimedia calls the image code makes.

    - en.wikipedia pageimages -> `lead` (a pageimage name, or None for none)
    - Commons search -> `search_payloads` popped in order if given, else `search_titles`
    - Commons imageinfo -> an entry for each requested title in `commons_titles`,
      whose thumbnail is https://upload.wikimedia.org/<title>.jpg
    - upload.wikimedia.org thumbnail download -> `download` (a _BytesResponse)
      or a small JPEG; a list is popped in order, one per download
    `calls` (a list) records (kind, params-or-url) for each request.
    """
    search_payloads = list(search_payloads or [])

    def fake_get(url, params=None, headers=None, timeout=None, stream=False):
        if url.startswith('https://upload.wikimedia.org/'):
            if calls is not None:
                calls.append(('download', url))
            if isinstance(download, list):
                return download.pop(0)
            return download or _BytesResponse(JPEG_HEADER)
        if 'wikipedia.org' in url:
            kind = 'lead'
            page = {'title': 'Article'}
            if lead:
                page['pageimage'] = lead
            payload = {'query': {'pages': {'1': page}}}
        elif params.get('list') == 'search':
            kind = 'search'
            payload = (search_payloads.pop(0) if search_payloads
                       else {'query': {'search': [{'title': t} for t in search_titles]}})
        else:
            kind = 'imageinfo'
            pages = {}
            for i, title in enumerate(params['titles'].split('|')):
                if title in commons_titles:
                    pages[str(i)] = {'title': title, 'imageinfo': [_imageinfo(
                        f'https://upload.wikimedia.org/{title[5:]}', author='A')]}
                else:
                    pages[str(-i - 1)] = {'title': title, 'missing': ''}
            payload = {'query': {'pages': pages}}
        if calls is not None:
            calls.append((kind, dict(params)))
        return _JsonResponse(payload)
    return fake_get


@pytest.fixture
def fresh_image_service():
    """The service module with clean caches and no real sleeping on busy retries."""
    import core.bird_image_service as svc
    svc.image_cache.clear()
    svc._wikimedia_inflight.clear()
    with patch.object(svc, '_SEARCH_BUSY_RETRY_DELAY', 0):
        yield svc
    svc.image_cache.clear()


class TestWikimediaSearchBusy:
    """Commons search answering HTTP 200 + cirrussearch-too-busy-error."""

    def test_busy_search_is_retried_once(self, fresh_image_service):
        svc = fresh_image_service
        calls = []
        fake = _fake_upstream(search_payloads=[_BUSY, {'query': {'search': [{'title': 'File:Robin.jpg'}]}}],
                              commons_titles={'File:Robin.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = svc.fetch_wikimedia_candidates('Robin', limit=8)
        assert err is None
        assert [c['fileTitle'] for c in cands] == ['File:Robin.jpg']
        assert [k for k, _ in calls].count('search') == 2

    def test_persistently_busy_search_is_503_not_404(self, fresh_image_service):
        svc = fresh_image_service
        fake = _fake_upstream(search_payloads=[_BUSY, _BUSY])
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cands, err = svc.fetch_wikimedia_candidates('Robin', limit=8)
        assert cands == []
        assert err['status'] == 503
        assert svc.get_cached_image('Robin', limit=8) is None  # failures are not cached

    def test_other_api_error_is_502_without_retry(self, fresh_image_service):
        svc = fresh_image_service
        calls = []
        fake = _fake_upstream(search_payloads=[{'error': {'code': 'badvalue'}}], calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            _, err = svc.fetch_wikimedia_candidates('Robin', limit=8)
        assert err['status'] == 502
        assert len(calls) == 1




class TestLookupDefaultPhoto:
    """lookup_default_photo: Wikipedia lead image first, Commons search as fallback."""

    W = 960

    def test_uses_lead_image_by_scientific_name_without_searching(self, fresh_image_service):
        svc = fresh_image_service
        calls = []
        fake = _fake_upstream(lead='Song_sparrow_in_Prospect_Park.jpg',
                              commons_titles={'File:Song sparrow in Prospect Park.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake), \
             patch('core.bird_image_service.resolve_to_scientific_name', return_value='Melospiza melodia'):
            cand, err = svc.lookup_default_photo('Song Sparrow', self.W)
        assert err is None
        assert cand['fileTitle'] == 'File:Song sparrow in Prospect Park.jpg'
        assert cand['pageUrl'] == 'https://commons.wikimedia.org/wiki/File:Song_sparrow_in_Prospect_Park.jpg'
        assert [k for k, _ in calls] == ['lead', 'imageinfo']
        assert calls[0][1]['titles'] == 'Melospiza melodia'
        assert calls[0][1]['redirects'] == '1'
        assert calls[1][1]['iiurlwidth'] == str(self.W)

    def test_unknown_name_looks_up_the_name_as_given(self, fresh_image_service):
        svc = fresh_image_service
        calls = []
        fake = _fake_upstream(lead='X.jpg', commons_titles={'File:X.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake), \
             patch('core.bird_image_service.resolve_to_scientific_name', return_value=None):
            svc.lookup_default_photo('Legacy Name', self.W)
        assert calls[0][1]['titles'] == 'Legacy Name'

    def test_no_lead_image_falls_back_to_search(self, fresh_image_service):
        svc = fresh_image_service
        calls = []
        fake = _fake_upstream(lead=None, search_titles=['File:Searched.jpg'],
                              commons_titles={'File:Searched.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cand, err = svc.lookup_default_photo('Robin', self.W)
        assert err is None
        assert cand['fileTitle'] == 'File:Searched.jpg'
        assert [k for k, _ in calls] == ['lead', 'search', 'imageinfo']

    def test_lead_image_not_on_commons_falls_back_to_search(self, fresh_image_service):
        svc = fresh_image_service
        fake = _fake_upstream(lead='Local_only.jpg', search_titles=['File:Searched.jpg'],
                              commons_titles={'File:Searched.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cand, err = svc.lookup_default_photo('Robin', self.W)
        assert err is None
        assert cand['fileTitle'] == 'File:Searched.jpg'

    def test_lead_lookup_network_error_falls_back_to_search(self, fresh_image_service):
        import requests as _requests
        svc = fresh_image_service
        upstream = _fake_upstream(search_titles=['File:Searched.jpg'], commons_titles={'File:Searched.jpg'})

        def fake_get(url, **kwargs):
            if 'wikipedia.org' in url:
                raise _requests.ConnectionError('down')
            return upstream(url, **kwargs)

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            cand, err = svc.lookup_default_photo('Robin', self.W)
        assert err is None
        assert cand['fileTitle'] == 'File:Searched.jpg'

    def test_no_search_results_is_404(self, fresh_image_service):
        svc = fresh_image_service
        fake = _fake_upstream(lead=None, search_titles=[])
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            cand, err = svc.lookup_default_photo('Robin', self.W)
        assert cand is None
        assert err['status'] == 404

    def test_failed_lead_lookup_plus_empty_search_is_not_404(self, fresh_image_service):
        """Only a lead lookup that answered can make 'no picture' definite."""
        import requests as _requests
        svc = fresh_image_service
        upstream = _fake_upstream(search_titles=[])

        def fake_get(url, **kwargs):
            if 'wikipedia.org' in url:
                raise _requests.ConnectionError('down')
            return upstream(url, **kwargs)

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            cand, err = svc.lookup_default_photo('Robin', self.W)
        assert cand is None
        assert err['status'] != 404

    def test_imageinfo_maps_normalized_titles_back(self, fresh_image_service):
        svc = fresh_image_service

        def fake_get(url, params=None, headers=None, timeout=None):
            return _JsonResponse({'query': {
                'normalized': [{'from': 'File:Under_score.jpg', 'to': 'File:Under score.jpg'}],
                'pages': {'1': {'title': 'File:Under score.jpg', 'imageinfo': [
                    _imageinfo('https://upload.wikimedia.org/u.jpg')]}},
            }})

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            cand, err = svc.lookup_file('File:Under_score.jpg', self.W)
        assert err is None
        assert cand['fileTitle'] == 'File:Under score.jpg'


@pytest.fixture
def photo_store(fresh_image_service, tmp_path):
    """bird_photo_store wired to tmp dirs, with clean failure memory."""
    import core.bird_photo_store as store
    images_dir = tmp_path / 'bird_images'
    images_dir.mkdir()
    cache_dir = images_dir / 'photo_cache'
    store._recent_failures.clear()
    with patch('core.bird_image_service.CUSTOM_BIRD_IMAGES_DIR', str(images_dir)), \
         patch.object(store, 'BIRD_PHOTO_CACHE_DIR', str(cache_dir)), \
         patch('core.bird_image_service.resolve_to_scientific_name', return_value=None):
        yield store, images_dir, cache_dir
    store._recent_failures.clear()


def _ANY_SPECIES():
    """may_fetch for the store tests: every species is one the station knows."""
    return True


def _save_choice(images_dir, species, file_title):
    sanitized = species.replace(' ', '_')
    with open(images_dir / f'{sanitized}.choice.json', 'w') as f:
        json.dump({
            'fileTitle': file_title,
            'imageUrl': f'https://upload.wikimedia.org/{file_title[5:]}',
            'pageUrl': f'https://commons.wikimedia.org/wiki/{file_title}',
            'licenseType': 'CC0',
        }, f)


class TestBirdPhotoStore:
    """resolve_photo: one stored picture per species, fetched once."""

    def test_default_photo_is_fetched_once_and_served_from_disk(self, photo_store):
        store, _, cache_dir = photo_store
        calls = []
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
            assert err is None
            n_calls = len(calls)
            again, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert len(calls) == n_calls  # second resolve touched no network
        assert photo['source'] == 'default'
        assert photo['fileTitle'] == 'File:Robin.jpg'
        assert photo['hasSavedChoice'] is False
        assert ('download', 'https://upload.wikimedia.org/Robin.jpg') in calls
        with open(photo['path'], 'rb') as f:
            assert f.read() == JPEG_HEADER
        assert again['version'] == photo['version']
        assert sorted(os.listdir(cache_dir)) == ['American_Robin.jpg', 'American_Robin.json']

    def test_saved_choice_is_shown_and_changes_rebuild(self, photo_store):
        store, images_dir, _ = photo_store
        fake = _fake_upstream(lead='Robin.jpg',
                              commons_titles={'File:Robin.jpg', 'File:Chosen.jpg', 'File:Other.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            default, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
            _save_choice(images_dir, 'American Robin', 'File:Chosen.jpg')
            chosen, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
            _save_choice(images_dir, 'American Robin', 'File:Other.jpg')
            other, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
            os.remove(images_dir / 'American_Robin.choice.json')
            back, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert (default['source'], default['fileTitle']) == ('default', 'File:Robin.jpg')
        assert (chosen['source'], chosen['fileTitle'], chosen['hasSavedChoice']) == ('chosen', 'File:Chosen.jpg', True)
        assert (other['source'], other['fileTitle']) == ('chosen', 'File:Other.jpg')
        assert (back['source'], back['fileTitle']) == ('default', 'File:Robin.jpg')
        versions = {default['version'], chosen['version'], other['version'], back['version']}
        assert len(versions) == 4  # every change gets a new url

    def test_saved_choice_gone_from_commons_shows_default_without_retrying(self, photo_store):
        store, images_dir, _ = photo_store
        _save_choice(images_dir, 'American Robin', 'File:Deleted.jpg')
        calls = []
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'}, calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
            n_calls = len(calls)
            store.resolve_photo('American Robin', _ANY_SPECIES)
        assert err is None
        assert (photo['source'], photo['fileTitle']) == ('default', 'File:Robin.jpg')
        assert photo['hasSavedChoice'] is True
        assert len(calls) == n_calls

    def test_no_photo_is_remembered_then_rechecked_after_a_week(self, photo_store):
        store, _, _ = photo_store
        calls = []
        fake = _fake_upstream(lead=None, search_titles=[], calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            photo, err = store.resolve_photo('Mystery Bird', _ANY_SPECIES)
            n_calls = len(calls)
            store.resolve_photo('Mystery Bird', _ANY_SPECIES)
            assert len(calls) == n_calls
            later = time.time() + store.NONE_RECHECK_SECONDS + 1
            with patch('core.bird_photo_store.time.time', return_value=later):
                store.resolve_photo('Mystery Bird', _ANY_SPECIES)
        assert err is None
        assert photo == {'source': 'none', 'hasSavedChoice': False}
        assert len(calls) > n_calls

    def test_transient_failure_is_not_stored_and_backs_off(self, photo_store):
        store, _, cache_dir = photo_store
        calls = []
        fake = _fake_upstream(lead=None, search_payloads=[_BUSY, _BUSY], calls=calls)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
            n_calls = len(calls)
            _, err2 = store.resolve_photo('American Robin', _ANY_SPECIES)
            assert len(calls) == n_calls  # within the backoff: no upstream call
            assert not (cache_dir / 'American_Robin.json').exists()  # failures aren't stored
            later = time.time() + store.FAILURE_BACKOFF_SECONDS + 1
            ok = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'})
            with patch('core.bird_image_service.requests.get', side_effect=ok), \
                 patch('core.bird_photo_store.time.time', return_value=later):
                retried, err3 = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert photo is None and err['status'] == 503
        assert err2['status'] == 503
        assert err3 is None and retried['source'] == 'default'

    def test_custom_upload_wins_without_network(self, photo_store):
        store, images_dir, _ = photo_store
        (images_dir / 'American_Robin.png').write_bytes(PNG_HEADER)
        with patch('core.bird_image_service.requests.get') as get:
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
        get.assert_not_called()
        assert err is None
        assert photo['source'] == 'custom'
        assert photo['path'].endswith('American_Robin.png')

    def test_non_image_download_is_rejected_and_not_stored(self, photo_store):
        store, _, cache_dir = photo_store
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'},
                              download=_BytesResponse(b'<html>nope</html>', 'text/html'))
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert photo is None
        assert err['status'] == 502
        assert not cache_dir.exists() or os.listdir(cache_dir) == []

    def test_oversized_download_is_abandoned_while_reading(self, photo_store):
        store, _, cache_dir = photo_store
        big, still_big = (_BytesResponse(JPEG_HEADER + b'x' * (64 * 1024 * 4)) for _ in range(2))
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'}, download=[big, still_big])
        with patch('core.bird_image_service.requests.get', side_effect=fake), \
             patch.object(store, 'MAX_PHOTO_BYTES', 64 * 1024):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert photo is None and err['status'] == 502
        for response in (big, still_big):
            assert 0 < response.bytes_read <= 2 * 64 * 1024  # stopped soon after the limit
        assert not cache_dir.exists() or os.listdir(cache_dir) == []

    @pytest.mark.parametrize('chosen', [False, True])
    def test_oversized_thumbnail_falls_back_to_a_smaller_one(self, photo_store, chosen):
        """A PNG lead image or choice can have a thumbnail over the limit; use a narrower one."""
        store, images_dir, _ = photo_store
        if chosen:
            _save_choice(images_dir, 'American Robin', 'File:Robin.png')
        small = PNG_HEADER + b'small'
        calls = []
        fake = _fake_upstream(
            lead='Robin.png', commons_titles={'File:Robin.png'}, calls=calls,
            download=[_BytesResponse(PNG_HEADER + b'x' * (64 * 1024 * 4), 'image/png'),
                      _BytesResponse(small, 'image/png')])
        with patch('core.bird_image_service.requests.get', side_effect=fake), \
             patch.object(store, 'MAX_PHOTO_BYTES', 64 * 1024):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert err is None
        assert photo['source'] == ('chosen' if chosen else 'default')
        with open(photo['path'], 'rb') as f:
            assert f.read() == small
        widths = [params['iiurlwidth'] for kind, params in calls if kind == 'imageinfo']
        assert widths == [str(store.PHOTO_WIDTH), str(store.FALLBACK_PHOTO_WIDTH)]

    def test_unknown_species_is_not_fetched_or_stored(self, photo_store):
        store, _, cache_dir = photo_store
        with patch('core.bird_image_service.requests.get') as get:
            photo, err = store.resolve_photo('Albert Einstein', may_fetch=lambda: False)
        get.assert_not_called()
        assert err is None and photo == {'source': 'none', 'hasSavedChoice': False}
        assert not cache_dir.exists()

    def test_stored_photo_is_served_without_asking_may_fetch(self, photo_store):
        store, _, _ = photo_store
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            store.resolve_photo('American Robin', _ANY_SPECIES)
        asked = []
        photo, _ = store.resolve_photo('American Robin', may_fetch=lambda: asked.append(1))
        assert photo['source'] == 'default' and asked == []

    def test_expired_failures_are_dropped(self, photo_store):
        store, _, _ = photo_store
        error = {'message': 'busy', 'status': 503}
        store._remember_failure(('Old Bird', None), error)
        later = time.time() + store.FAILURE_BACKOFF_SECONDS + 1
        with patch('core.bird_photo_store.time.time', return_value=later):
            store._remember_failure(('New Bird', None), error)
        assert list(store._recent_failures) == [('New Bird', None)]

    def test_non_wikimedia_thumbnail_url_is_refused(self, photo_store):
        store, _, _ = photo_store

        def fake_get(url, params=None, headers=None, timeout=None):
            if 'wikipedia.org' in url:
                return _JsonResponse({'query': {'pages': {'1': {'pageimage': 'Robin.jpg'}}}})
            if params:
                return _JsonResponse({'query': {'pages': {'1': {
                    'title': 'File:Robin.jpg',
                    'imageinfo': [_imageinfo('https://evil.example/r.jpg')],
                }}}})
            raise AssertionError(f'should not download {url}')

        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            photo, err = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert photo is None and err['status'] == 502

    def test_replaced_picture_with_new_extension_drops_the_old_file(self, photo_store):
        store, images_dir, cache_dir = photo_store
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg', 'File:Chosen.png'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            store.resolve_photo('American Robin', _ANY_SPECIES)
        _save_choice(images_dir, 'American Robin', 'File:Chosen.png')
        png = _fake_upstream(commons_titles={'File:Chosen.png'},
                             download=_BytesResponse(PNG_HEADER, 'image/png'))
        with patch('core.bird_image_service.requests.get', side_effect=png):
            photo, _ = store.resolve_photo('American Robin', _ANY_SPECIES)
        assert photo['contentType'] == 'image/png'
        assert sorted(os.listdir(cache_dir)) == ['American_Robin.json', 'American_Robin.png']

    def test_concurrent_first_requests_share_one_build(self, photo_store):
        import threading as _threading
        store, _, _ = photo_store
        downloads = []
        release = _threading.Event()
        upstream = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'})

        def fake_get(url, **kwargs):
            if url.startswith('https://upload.wikimedia.org/'):
                downloads.append(url)
                release.wait(timeout=5)
            return upstream(url, **kwargs)

        results = []
        with patch('core.bird_image_service.requests.get', side_effect=fake_get):
            threads = [_threading.Thread(target=lambda: results.append(store.resolve_photo('American Robin', _ANY_SPECIES)))
                       for _ in range(4)]
            for t in threads:
                t.start()
            time.sleep(0.2)
            release.set()
            for t in threads:
                t.join(timeout=5)
        assert len(downloads) == 1
        assert len({r[0]['version'] for r in results}) == 1


class TestBirdPhotoRoutes:
    """GET /api/bird/<species>/photo/info and /photo."""

    @pytest.fixture
    def photo_client(self, fresh_image_service):
        import core.bird_photo_store as store
        store._recent_failures.clear()
        with tempfile.TemporaryDirectory() as tmpdir:
            app, images_dir, patches = _make_client(tmpdir)
            try:
                with app.test_client() as client, \
                     patch('core.bird_image_service.resolve_to_scientific_name', return_value=None):
                    yield client, images_dir
            finally:
                for p in patches:
                    p.stop()
                store._recent_failures.clear()

    def test_info_then_versioned_photo(self, photo_client):
        client, _ = photo_client
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            info = client.get('/api/bird/American Robin/photo/info')
        body = info.get_json()
        assert info.status_code == 200
        assert body['source'] == 'default'
        assert body['authorName'] == 'A' and body['licenseType'] == 'CC0'
        assert 'path' not in body and 'contentType' not in body

        with patch('core.bird_image_service.requests.get') as get:
            photo = client.get(f"/api/bird/American Robin/photo?v={body['version']}")
            unversioned = client.get('/api/bird/American Robin/photo')
        get.assert_not_called()
        assert photo.status_code == 200
        assert photo.data == JPEG_HEADER
        assert photo.mimetype == 'image/jpeg'
        assert 'immutable' in photo.headers['Cache-Control']
        assert unversioned.headers['Cache-Control'] == 'no-cache'

    def test_custom_upload_is_served_as_the_photo(self, photo_client):
        client, images_dir = photo_client
        with open(os.path.join(images_dir, 'American_Robin.png'), 'wb') as f:
            f.write(PNG_HEADER)
        info = client.get('/api/bird/American Robin/photo/info').get_json()
        photo = client.get(f"/api/bird/American Robin/photo?v={info['version']}")
        assert info['source'] == 'custom'
        assert photo.data == PNG_HEADER

    def test_no_photo_is_200_info_and_404_photo(self, photo_client):
        client, _ = photo_client
        fake = _fake_upstream(lead=None, search_titles=[])
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            info = client.get('/api/bird/Mystery Bird/photo/info')
            photo = client.get('/api/bird/Mystery Bird/photo')
        assert info.status_code == 200
        assert info.get_json()['source'] == 'none'
        assert photo.status_code == 404

    def test_busy_wikimedia_is_503_not_none(self, photo_client):
        """The gallery tells 'no photo' from 'try later' by this status."""
        client, _ = photo_client
        fake = _fake_upstream(lead=None, search_payloads=[_BUSY, _BUSY])
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            info = client.get('/api/bird/American Robin/photo/info')
        assert info.status_code == 503

    def test_rate_limit_echoes_retry_after(self, photo_client):
        client, _ = photo_client
        limited = _BytesResponse(b'', status_code=429)
        limited.headers['Retry-After'] = '42'
        fake = _fake_upstream(lead='Robin.jpg', commons_titles={'File:Robin.jpg'}, download=limited)
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            info = client.get('/api/bird/American Robin/photo/info')
        assert info.status_code == 429
        assert info.headers.get('Retry-After') == '42'

    def test_candidates_put_the_current_photo_first(self, photo_client):
        client, images_dir = photo_client
        _save_choice(Path(images_dir), 'American Robin', 'File:Chosen.jpg')
        fake = _fake_upstream(search_titles=['File:Searched.jpg', 'File:Chosen.jpg'],
                              commons_titles={'File:Searched.jpg', 'File:Chosen.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            body = client.get('/api/wikimedia_image/candidates',
                              query_string={'species': 'American Robin'}).get_json()
        assert [c['fileTitle'] for c in body['candidates']] == ['File:Chosen.jpg', 'File:Searched.jpg']
        assert body['selectedFileTitle'] == 'File:Chosen.jpg'

    def test_candidates_without_saved_choice_report_none_selected(self, photo_client):
        client, _ = photo_client
        fake = _fake_upstream(lead='Lead.jpg', search_titles=['File:Searched.jpg'],
                              commons_titles={'File:Lead.jpg', 'File:Searched.jpg'})
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            body = client.get('/api/wikimedia_image/candidates',
                              query_string={'species': 'American Robin'}).get_json()
        assert [c['fileTitle'] for c in body['candidates']] == ['File:Lead.jpg', 'File:Searched.jpg']
        assert body['selectedFileTitle'] is None

    def test_candidates_still_offer_the_current_photo_when_search_is_busy(self, photo_client):
        client, _ = photo_client
        fake = _fake_upstream(lead='Lead.jpg', commons_titles={'File:Lead.jpg'}, search_payloads=[_BUSY, _BUSY])
        with patch('core.bird_image_service.requests.get', side_effect=fake):
            response = client.get('/api/wikimedia_image/candidates', query_string={'species': 'American Robin'})
        body = response.get_json()
        assert response.status_code == 200
        assert [c['fileTitle'] for c in body['candidates']] == ['File:Lead.jpg']
        # The failed search is still reported, so the picker can offer a retry.
        assert body['errorStatus'] == 503 and body['error']

    def test_species_the_station_never_detected_is_not_fetched(self, photo_client):
        """The endpoints are public: an arbitrary name must not cost a lookup or a stored file."""
        import core.api_infra as infra
        client, images_dir = photo_client
        infra.db_manager.has_species.return_value = False
        with patch('core.bird_image_service.requests.get') as get:
            info = client.get('/api/bird/Albert Einstein/photo/info')
            photo = client.get('/api/bird/Albert Einstein/photo')
        get.assert_not_called()
        assert info.status_code == 200 and info.get_json()['source'] == 'none'
        assert photo.status_code == 404
        assert not os.path.exists(os.path.join(images_dir, 'photo_cache'))
