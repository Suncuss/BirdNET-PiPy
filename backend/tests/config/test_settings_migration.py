"""Tests for one-time settings migrations in config.settings."""

import json
import os
import tempfile
from unittest.mock import patch

import config.settings as settings_module
from config.settings import DEFAULT_SETTINGS, load_user_settings


def _write_settings_file(path, data):
    with open(path, 'w') as f:
        json.dump(data, f)


def _load_with_file(user_data):
    with tempfile.TemporaryDirectory() as tmpdir:
        path = os.path.join(tmpdir, 'user_settings.json')
        _write_settings_file(path, user_data)
        with patch.object(settings_module, 'USER_SETTINGS_PATH', path):
            result = load_user_settings()
        with open(path) as f:
            on_disk = json.load(f)
    return result, on_disk


class TestSpectrogramFloorMigration:
    """A persisted stale min_dbfs must be reset so the new default reaches users.

    min_dbfs has no UI, so the frontend re-saves whatever it loaded; the shallow
    per-section merge in load_user_settings would otherwise freeze an old default
    forever. The migration resets superseded values and persists the fix.
    """

    def test_resets_legacy_120_floor_to_current_default(self):
        current = DEFAULT_SETTINGS['spectrogram']['min_dbfs']
        result, on_disk = _load_with_file(
            {'spectrogram': {'min_dbfs': -120}, 'detection': {'cutoff': 0.4}}
        )
        assert result['spectrogram']['min_dbfs'] == current
        # Persisted so it runs once and the frontend gets the corrected value.
        assert on_disk['spectrogram']['min_dbfs'] == current
        # The user's other saved data is preserved...
        assert on_disk['detection']['cutoff'] == 0.4
        # ...and the write stays minimal (no full default set frozen in).
        assert 'storage' not in on_disk

    def test_resets_intermediate_90_floor(self):
        current = DEFAULT_SETTINGS['spectrogram']['min_dbfs']
        result, on_disk = _load_with_file({'spectrogram': {'min_dbfs': -90}})
        assert result['spectrogram']['min_dbfs'] == current
        assert on_disk['spectrogram']['min_dbfs'] == current

    def test_leaves_current_default_untouched(self):
        current = DEFAULT_SETTINGS['spectrogram']['min_dbfs']
        original = {'spectrogram': {'min_dbfs': current}, 'detection': {'cutoff': 0.4}}
        result, on_disk = _load_with_file(original)
        assert result['spectrogram']['min_dbfs'] == current
        # No migration write — the file is left exactly as it was.
        assert on_disk == original

    def test_missing_spectrogram_section_is_noop(self):
        current = DEFAULT_SETTINGS['spectrogram']['min_dbfs']
        result, on_disk = _load_with_file({'detection': {'cutoff': 0.4}})
        # Falls back to the current default in memory; nothing is persisted/frozen.
        assert result['spectrogram']['min_dbfs'] == current
        assert 'spectrogram' not in on_disk


class TestGeomodelThresholdMigration:
    """A saved copy of the old V3 default moves once; everything else is the user's."""

    @staticmethod
    def _saved(threshold, model_type='birdnet_v3', **model):
        return {'model': {'type': model_type, **model},
                'detection': {'cutoff': 0.4, 'species_filter_threshold': threshold}}

    def test_old_default_moves_and_is_marked(self):
        result, on_disk = _load_with_file(self._saved(0.15))
        assert result['detection']['species_filter_threshold'] == 0.1
        assert on_disk == self._saved(0.1, geomodel_scale=4)

    def test_same_value_chosen_later_is_kept(self):
        saved = self._saved(0.15, geomodel_scale=4)
        result, on_disk = _load_with_file(saved)
        assert result['detection']['species_filter_threshold'] == 0.15
        assert on_disk == saved

    def test_other_values_and_v2_are_untouched(self):
        for saved in (self._saved(0.2), self._saved(0.15, model_type='birdnet')):
            result, on_disk = _load_with_file(saved)
            assert result['detection'] == {**DEFAULT_SETTINGS['detection'], **saved['detection']}
            assert on_disk == saved
