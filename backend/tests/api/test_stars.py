"""Tests for starred detections over the API: the star endpoint, the
``starred`` field on owner payloads, the Table filter, the species page's
starred list, the CSV column, and that anonymous callers never see stars."""

import csv
import io
import json
from unittest.mock import patch

from tests.api.conftest import auth_enabled_app, insert_detection, iso_ago, login_owner


def _star(client, detection_id, starred=True):
    return client.put(f'/api/detections/{detection_id}/star',
                      data=json.dumps({'starred': starred}),
                      content_type='application/json')


def _starred_flags(response):
    return {d['id']: d['starred'] for d in response.get_json()['detections']}


class TestStarEndpoint:

    def test_star_and_unstar_show_in_table_payload(self, api_client, real_db_manager):
        a = insert_detection(real_db_manager, timestamp='2024-01-15T10:00:00')
        b = insert_detection(real_db_manager, timestamp='2024-01-15T11:00:00')

        response = _star(api_client, a)
        assert response.status_code == 200
        assert response.get_json() == {'id': a, 'starred': True}
        assert _starred_flags(api_client.get('/api/detections')) == {a: True, b: False}

        assert _star(api_client, a, starred=False).status_code == 200
        assert _starred_flags(api_client.get('/api/detections')) == {a: False, b: False}

    def test_is_idempotent_and_keeps_the_original_starred_at(self, api_client, real_db_manager):
        detection_id = insert_detection(real_db_manager)
        assert _star(api_client, detection_id).status_code == 200
        with real_db_manager.get_db_connection() as conn:
            first = conn.execute("SELECT starred_at FROM starred_detections").fetchall()

        assert _star(api_client, detection_id).status_code == 200
        with real_db_manager.get_db_connection() as conn:
            assert conn.execute("SELECT starred_at FROM starred_detections").fetchall() == first

        # Unstarring twice is harmless too
        assert _star(api_client, detection_id, starred=False).status_code == 200
        assert _star(api_client, detection_id, starred=False).status_code == 200

    def test_missing_detection_is_404(self, api_client, real_db_manager):
        assert _star(api_client, 12345).status_code == 404

    def test_rejects_a_non_boolean_body(self, api_client, real_db_manager):
        detection_id = insert_detection(real_db_manager)
        for body in ({}, {'starred': 1}, {'starred': 'yes'}, None):
            response = api_client.put(f'/api/detections/{detection_id}/star',
                                      data=json.dumps(body),
                                      content_type='application/json')
            assert response.status_code == 400

    def test_retryable_503_during_the_index_build(self, api_client, real_db_manager):
        from core import maintenance_lease
        detection_id = insert_detection(real_db_manager)
        maintenance_lease.acquire(real_db_manager, 'index_build', 'builder', 120)

        response = _star(api_client, detection_id)
        assert response.status_code == 503
        assert response.get_json()['retryable'] is True
        assert real_db_manager.get_starred_ids([detection_id]) == set()

        maintenance_lease.release(real_db_manager, 'builder')
        assert _star(api_client, detection_id).status_code == 200

    def test_deleting_a_detection_removes_its_star(self, api_client, real_db_manager):
        detection_id = insert_detection(real_db_manager)
        _star(api_client, detection_id)

        with patch('core.auth.is_authenticated', return_value=True):
            assert api_client.delete(f'/api/detections/{detection_id}').status_code == 200

        with real_db_manager.get_db_connection() as conn:
            assert conn.execute("SELECT COUNT(*) FROM starred_detections").fetchone()[0] == 0


class TestStarredTableFilter:

    def _seed(self, db):
        ids = {
            'robin_old': insert_detection(db, timestamp='2024-01-10T08:00:00', confidence=0.7),
            'robin_new': insert_detection(db, timestamp='2024-01-12T08:00:00', confidence=0.95),
            'jay': insert_detection(db, timestamp='2024-01-11T08:00:00', confidence=0.8,
                                    common_name='Blue Jay',
                                    scientific_name='Cyanocitta cristata'),
            'unstarred': insert_detection(db, timestamp='2024-01-13T08:00:00'),
        }
        for key in ('robin_old', 'robin_new', 'jay'):
            db.set_detection_starred(ids[key], True)
        return ids

    def test_lists_only_starred_newest_first(self, api_client, real_db_manager):
        ids = self._seed(real_db_manager)
        data = api_client.get('/api/detections?starred=1').get_json()

        assert [d['id'] for d in data['detections']] == [
            ids['robin_new'], ids['jay'], ids['robin_old']]
        assert all(d['starred'] for d in data['detections'])
        assert data['pagination']['total_items'] == 3

    def test_combines_with_species_dates_and_sort(self, api_client, real_db_manager):
        ids = self._seed(real_db_manager)

        data = api_client.get('/api/detections?starred=1&species=American Robin'
                              '&sort=confidence&order=asc').get_json()
        assert [d['id'] for d in data['detections']] == [ids['robin_old'], ids['robin_new']]

        data = api_client.get('/api/detections?starred=1'
                              '&start_date=2024-01-11&end_date=2024-01-11').get_json()
        assert [d['id'] for d in data['detections']] == [ids['jay']]
        assert data['pagination']['total_items'] == 1

    def test_paginates(self, api_client, real_db_manager):
        ids = self._seed(real_db_manager)
        data = api_client.get('/api/detections?starred=1&per_page=2&page=2').get_json()
        assert [d['id'] for d in data['detections']] == [ids['robin_old']]
        assert data['pagination']['total_items'] == 3

    def test_localized_name_sort_keeps_the_filter(self, api_client, real_db_manager):
        """The non-English name sort takes the bucket-walk path; the starred
        filter must survive it (that path orders the stars in Python)."""
        ids = self._seed(real_db_manager)
        with patch('core.routes.detections.load_user_settings',
                   return_value={'display': {'bird_name_language': 'de'}}):
            data = api_client.get('/api/detections?starred=1&sort=common_name').get_json()

        assert sorted(d['id'] for d in data['detections']) == sorted(
            [ids['robin_old'], ids['robin_new'], ids['jay']])
        assert data['pagination']['total_items'] == 3


class TestSpeciesStarredRecordings:

    def test_sort_starred_lists_only_starred_recordings(
            self, api_client, real_db_manager, create_recording_files):
        first = insert_detection(real_db_manager, timestamp='2024-01-10T08:00:00')
        insert_detection(real_db_manager, timestamp='2024-01-11T08:00:00')
        third = insert_detection(real_db_manager, timestamp='2024-01-12T08:00:00')
        create_recording_files(real_db_manager, species_name='American Robin')
        real_db_manager.set_detection_starred(first, True)
        real_db_manager.set_detection_starred(third, True)

        response = api_client.get('/api/bird/American Robin/recordings?sort=starred')
        assert response.status_code == 200
        recordings = response.get_json()
        assert [r['id'] for r in recordings] == [third, first]
        assert all(r['starred'] for r in recordings)

        # The other sorts carry the flag for each recording
        recent = api_client.get('/api/bird/American Robin/recordings?sort=recent').get_json()
        assert {r['id']: r['starred'] for r in recent}[third] is True
        assert len([r for r in recent if r['starred']]) == 2

    def test_detail_payload_carries_the_flag_for_the_owner(self, api_client, real_db_manager):
        detection_id = insert_detection(real_db_manager)
        real_db_manager.set_detection_starred(detection_id, True)
        data = api_client.get(
            f'/api/bird/American Robin/recording/{detection_id}').get_json()
        assert data['starred'] is True


class TestStarsAreOwnerOnly:

    def test_anonymous_callers_never_see_or_set_stars(self, real_db_manager):
        detection_id = insert_detection(real_db_manager, timestamp=iso_ago(days_ago=1))
        real_db_manager.set_detection_starred(detection_id, True)

        with auth_enabled_app(real_db_manager, access={'table_public': True}) as (client, _):
            assert _star(client, detection_id, starred=False).status_code == 401
            assert real_db_manager.get_starred_ids([detection_id]) == {detection_id}

            table = client.get('/api/detections').get_json()['detections']
            assert table and all('starred' not in d for d in table)
            # The filter is ignored rather than revealing which rows are starred
            ignored = client.get('/api/detections?starred=1').get_json()
            assert [d['id'] for d in ignored['detections']] == [d['id'] for d in table]

            detail = client.get(f'/api/bird/American Robin/recording/{detection_id}')
            assert detail.status_code == 200
            assert 'starred' not in detail.get_json()

            starred_sort = client.get('/api/bird/American Robin/recordings?sort=starred')
            assert starred_sort.status_code == 400

            recent = client.get('/api/bird/American Robin/recordings').get_json()
            assert all('starred' not in r for r in recent)

            # The owner, once signed in, sees and sets them
            login_owner(client)
            detail = client.get(f'/api/bird/American Robin/recording/{detection_id}')
            assert detail.get_json()['starred'] is True
            assert _star(client, detection_id, starred=False).status_code == 200


class TestStarredExportColumn:

    def test_csv_has_starred_as_the_last_column(self, api_client, real_db_manager):
        from core.export_jobs import CSV_HEADER
        assert CSV_HEADER[-1] == 'starred'
        # Existing columns keep their positions for scripts that read by index
        assert CSV_HEADER[:14] == [
            'id', 'timestamp', 'group_timestamp', 'scientific_name', 'common_name',
            'confidence', 'latitude', 'longitude', 'cutoff', 'sensitivity',
            'overlap', 'week', 'extra', 'audio_source']

        starred_id = insert_detection(real_db_manager, timestamp='2024-01-15T10:00:00')
        plain_id = insert_detection(real_db_manager, timestamp='2024-01-15T11:00:00')
        real_db_manager.set_detection_starred(starred_id, True)

        response = api_client.get('/api/detections/export')
        rows = list(csv.DictReader(io.StringIO(response.data.decode('utf-8'))))
        assert {int(r['id']): r['starred'] for r in rows} == {
            starred_id: '1', plain_id: '0'}
