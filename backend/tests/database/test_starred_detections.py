"""Tests for the starred_detections table (core.db_schema) and its DB methods:
creation without a migration step, the delete trigger, and the star-first
query plan that keeps the Starred filter cheap on large databases."""
import sqlite3

import pytest

from core.db import _STARRED_SOURCE, DatabaseManager
from core.db_schema import SCHEMA_VERSION


def _detection(timestamp, **overrides):
    return {
        'timestamp': timestamp,
        'group_timestamp': timestamp,
        'scientific_name': 'Turdus migratorius',
        'common_name': 'American Robin',
        'confidence': 0.9,
        'latitude': 40.7,
        'longitude': -74.0,
        'cutoff': 0.5,
        'sensitivity': 0.75,
        'overlap': 0.25,
        **overrides,
    }


@pytest.fixture
def db(tmp_path):
    return DatabaseManager(db_path=str(tmp_path / 'birds.db'))


def _schema_objects(path):
    conn = sqlite3.connect(path)
    try:
        return {(r[0], r[1]) for r in conn.execute(
            "SELECT type, name FROM sqlite_master WHERE name IN "
            "('starred_detections', 'trg_detections_unstar')")}
    finally:
        conn.close()


class TestSchema:

    def test_fresh_database_has_table_and_trigger(self, tmp_path):
        path = str(tmp_path / 'fresh.db')
        DatabaseManager(db_path=path)
        assert _schema_objects(path) == {
            ('table', 'starred_detections'), ('trigger', 'trg_detections_unstar')}

    def test_existing_database_gains_them_without_a_version_bump(self, tmp_path):
        """A database from before stars (no table, current version) gets the
        table and trigger on startup, and stays at the same schema version,
        so older code reading it later sees nothing unfamiliar."""
        path = str(tmp_path / 'existing.db')
        DatabaseManager(db_path=path)
        conn = sqlite3.connect(path)
        conn.executescript("DROP TRIGGER trg_detections_unstar; "
                           "DROP TABLE starred_detections;")
        conn.close()
        assert _schema_objects(path) == set()

        DatabaseManager(db_path=path)

        assert len(_schema_objects(path)) == 2
        conn = sqlite3.connect(path)
        try:
            assert conn.execute("PRAGMA user_version").fetchone()[0] == SCHEMA_VERSION
        finally:
            conn.close()


class TestStarMethods:

    def test_set_and_read_back(self, db):
        a = db.insert_detection(_detection('2024-01-01T08:00:00'))
        b = db.insert_detection(_detection('2024-01-02T08:00:00'))

        assert db.set_detection_starred(a, True) is True
        assert db.get_starred_ids([a, b, None]) == {a}
        assert db.set_detection_starred(a, False) is True
        assert db.get_starred_ids([a, b]) == set()
        assert db.get_starred_ids([]) == set()

    def test_missing_detection_is_reported_and_not_starred(self, db):
        assert db.set_detection_starred(424242, True) is False
        with db.get_db_connection() as conn:
            assert conn.execute("SELECT COUNT(*) FROM starred_detections").fetchone()[0] == 0

    def test_a_plain_delete_removes_the_star(self, db):
        """The trigger, not our delete path, removes the star — so it also
        holds for code that predates stars (a downgrade) or a future path."""
        a = db.insert_detection(_detection('2024-01-01T08:00:00'))
        b = db.insert_detection(_detection('2024-01-02T08:00:00'))
        db.set_detection_starred(a, True)
        db.set_detection_starred(b, True)

        with db.get_db_connection() as conn:
            conn.execute("DELETE FROM detections WHERE id = ?", (a,))
            conn.commit()

        assert db.get_starred_ids([a, b]) == {b}


class TestLocalizedStarredPage:

    def test_orders_by_the_given_species_order_then_newest(self, db):
        robin_old = db.insert_detection(_detection('2024-01-01T08:00:00'))
        robin_new = db.insert_detection(_detection('2024-01-03T08:00:00'))
        jay = db.insert_detection(_detection('2024-01-02T08:00:00',
                                             common_name='Blue Jay',
                                             scientific_name='Cyanocitta cristata'))
        db.insert_detection(_detection('2024-01-04T08:00:00'))  # not starred
        for detection_id in (robin_old, robin_new, jay):
            db.set_detection_starred(detection_id, True)

        order = ['Cyanocitta cristata', 'Turdus migratorius']
        rows, total = db.get_paginated_detections_localized(order, starred=True)
        assert [r['id'] for r in rows] == [jay, robin_new, robin_old]
        assert total == 3

        rows, total = db.get_paginated_detections_localized(
            order, page=2, per_page=2, starred=True)
        assert [r['id'] for r in rows] == [robin_old]
        assert total == 3


class TestStarredQueryPlan:

    def test_starred_queries_read_the_star_table_first(self, db):
        """With many rows of one species and an index on it, the planner
        would rather walk the species index and probe for stars (measured at
        150k rows: it did). The CROSS JOIN source must keep the star table as
        the outer loop, so the cost follows the number of stars."""
        rows = [_detection(f'2024-01-01T{h:02d}:{m:02d}:00')
                for h in range(24) for m in range(60)]
        for row in rows[:600]:
            db.insert_detection(row)
        db.set_detection_starred(1, True)
        with db.get_db_connection() as conn:
            conn.execute("ANALYZE")
            plan = [r[3] for r in conn.execute(
                f"EXPLAIN QUERY PLAN SELECT id FROM {_STARRED_SOURCE} "
                "WHERE scientific_name IN (?) ORDER BY timestamp DESC LIMIT 16",
                ['Turdus migratorius'])]
        assert 'starred_detections' in plan[0]
