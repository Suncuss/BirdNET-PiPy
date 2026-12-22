"""Tests for API contract regression - ensuring response format stability."""

import datetime
import logging
from unittest.mock import MagicMock

import numpy as np
import pytest


class TestModelServiceStatus:
    def test_status_route_reports_degraded_location_filter(self, monkeypatch):
        from config.constants import ModelType
        from model_service import inference_server
        from model_service.location_filter import NoFilter

        model = MagicMock()
        model.name = "BirdNET V3"
        model.version = "3.0.1"
        location_filter = NoFilter.degraded(
            code="geomodel_validation_failed",
            message="Location filtering failed to start.",
        )
        monkeypatch.setattr(inference_server, "model", model)
        monkeypatch.setattr(inference_server, "model_type", ModelType.BIRDNET_V3)
        monkeypatch.setattr(inference_server, "location_filter", location_filter)

        response = inference_server.app.test_client().get("/api/status")

        assert response.status_code == 200
        payload = response.get_json()
        assert payload["status"] == "degraded"
        assert payload["model"] == {
            "type": "birdnet_v3",
            "name": "BirdNET V3",
            "version": "3.0.1",
        }
        assert payload["location_filter"]["code"] == "geomodel_validation_failed"


class TestBuildDetectionResult:
    """Test build_detection_result() maintains expected API contract."""

    @pytest.fixture
    def mock_model(self):
        """Create a mock model that implements BirdDetectionModel interface."""
        model = MagicMock()
        model.name = "birdnet"
        model.version = "2.4"
        model.chunk_length_seconds = 3.0
        model.get_ebird_code.return_value = "amerob"
        return model

    @pytest.fixture
    def sample_species(self):
        """Sample species detection tuple from model output."""
        return ("Turdus migratorius_American Robin", 0.85)

    @pytest.fixture
    def sample_params(self):
        """Sample parameters for build_detection_result."""
        return {
            "chunk_index": 1,
            "total_chunks": 3,
            "step_seconds": 3.0,
            "file_timestamp": datetime.datetime(2024, 6, 15, 10, 30, 0),
            "source_file_name": "20240615_103000.wav",
            "lat": 42.47,
            "lon": -76.45,
            "cutoff": 0.60,
            "sensitivity": 0.75,
            "overlap": 0.0
        }

    def test_result_has_required_fields(self, mock_model, sample_species, sample_params):
        """Test that result contains all required database schema fields."""
        from model_service.inference_server import build_detection_result

        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],
            sample_params["total_chunks"],
            sample_params["step_seconds"],
            sample_params["file_timestamp"],
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model
        )

        # Required database schema fields
        assert "timestamp" in result
        assert "group_timestamp" in result
        assert "scientific_name" in result
        assert "common_name" in result
        assert "confidence" in result
        assert "latitude" in result
        assert "longitude" in result
        assert "cutoff" in result
        assert "sensitivity" in result
        assert "overlap" in result
        assert "extra" in result

    def test_extra_contains_model_info(self, mock_model, sample_species, sample_params):
        """Test that extra field contains model name and version."""
        from model_service.inference_server import build_detection_result

        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],
            sample_params["total_chunks"],
            sample_params["step_seconds"],
            sample_params["file_timestamp"],
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model
        )

        # Critical API contract - extra must contain model info
        assert result["extra"]["model"] == "birdnet"
        assert result["extra"]["model_version"] == "2.4"
        assert result["extra"]["ebird_code"] == "amerob"

    def test_v31_release_is_persisted_in_detection_metadata(
        self, mock_model, sample_species, sample_params
    ):
        """New V3 detections retain the exact bundled release version."""
        from model_service.inference_server import build_detection_result

        mock_model.version = "3.0.1"
        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],
            sample_params["total_chunks"],
            sample_params["step_seconds"],
            sample_params["file_timestamp"],
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model,
        )

        assert result["extra"]["model_version"] == "3.0.1"

    def test_species_parsing(self, mock_model, sample_species, sample_params):
        """Test correct parsing of species label into scientific and common name."""
        from model_service.inference_server import build_detection_result

        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],
            sample_params["total_chunks"],
            sample_params["step_seconds"],
            sample_params["file_timestamp"],
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model
        )

        # Species label is "Turdus migratorius_American Robin"
        # scientific_name should be first part (before underscore)
        # common_name should be everything after underscore
        assert result["scientific_name"] == "Turdus migratorius"
        assert result["common_name"] == "American Robin"
        assert result["confidence"] == 0.85

    def test_timestamp_calculation(self, mock_model, sample_species, sample_params):
        """Test timestamp is correctly offset by chunk index and step size."""
        from model_service.inference_server import build_detection_result

        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],  # chunk_index = 1
            sample_params["total_chunks"],
            sample_params["step_seconds"],  # step_seconds = 3.0
            sample_params["file_timestamp"],  # 10:30:00
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model
        )

        # timestamp should be file_timestamp + (chunk_index * step_seconds)
        # 10:30:00 + (1 * 3.0s) = 10:30:03
        expected_timestamp = datetime.datetime(2024, 6, 15, 10, 30, 3)
        assert result["timestamp"] == expected_timestamp.isoformat()

    def test_bird_song_duration_from_model(self, mock_model, sample_species, sample_params):
        """Test bird_song_duration comes from model.chunk_length_seconds."""
        from model_service.inference_server import build_detection_result

        # Set model chunk length to specific value
        mock_model.chunk_length_seconds = 3.0

        result = build_detection_result(
            sample_species,
            sample_params["chunk_index"],
            sample_params["total_chunks"],
            sample_params["step_seconds"],
            sample_params["file_timestamp"],
            sample_params["source_file_name"],
            sample_params["lat"],
            sample_params["lon"],
            sample_params["cutoff"],
            sample_params["sensitivity"],
            sample_params["overlap"],
            mock_model
        )

        assert result["bird_song_duration"] == 3.0


class TestGetScientificName:
    """Test scientific name extraction helper function."""

    def test_standard_label_format(self):
        """Test extraction from standard BirdNET label format."""
        from model_service.label_utils import get_scientific_name

        label = "Turdus migratorius_American Robin"
        result = get_scientific_name(label)
        assert result == "Turdus migratorius"

    def test_label_with_multiple_underscores(self):
        """Test extraction when common name has underscores."""
        from model_service.label_utils import get_scientific_name

        label = "Corvus brachyrhynchos_American Crow"
        result = get_scientific_name(label)
        assert result == "Corvus brachyrhynchos"

    def test_minimal_label(self):
        """Test extraction with minimal label (only two parts)."""
        from model_service.label_utils import get_scientific_name

        label = "Genus species_Common Name"
        result = get_scientific_name(label)
        assert result == "Genus species"

    def test_single_word_returns_as_is(self):
        """Test single-word labels are returned unchanged."""
        from model_service.label_utils import get_scientific_name

        label = "Unknown"
        result = get_scientific_name(label)
        assert result == "Unknown"


class TestProcessAudioFileErrorHandling:
    """Test graceful handling for known inference shape mismatch failures."""

    def test_returns_empty_results_on_input_shape_mismatch(self, monkeypatch, caplog):
        from model_service import inference_server
        from model_service.location_filter import LocationContext

        model = MagicMock()
        model.name = "birdnet"
        model.version = "2.4"
        model.sample_rate = 48000
        model.chunk_length_seconds = 3.0
        model.predict_chunk.side_effect = ValueError(
            "Cannot set tensor: Dimension mismatch. Got 96000 but expected 144000 for dimension 1 of input 0."
        )

        location_filter = MagicMock()
        location_filter.filter.return_value = LocationContext.disabled(0.03)

        # Simulate a stale 32kHz-sized chunk arriving after model change/restart.
        monkeypatch.setattr(
            inference_server,
            "split_audio",
            lambda *args, **kwargs: [np.zeros(96000, dtype=np.float32)]
        )

        with caplog.at_level(logging.WARNING):
            results = inference_server.process_audio_file(
                model=model,
                location_filter=location_filter,
                audio_file_path="/tmp/20260222_201024.wav",
                lat=40.15,
                lon=-75.27,
                sensitivity=0.75,
                cutoff=0.75,
                overlap=0.0,
                recording_length=9.0,
                allowed_species=[],
                blocked_species=[],
                included_species=[]
            )

        assert results == []
        assert model.predict_chunk.call_count == 1
        assert any(
            "Skipping audio file due to model input shape mismatch" in record.message
            for record in caplog.records
        )


class TestSpeciesFilterRules:
    """Test the 3-tier species filter: blocked > allowed-whitelist > location+include.

    The candidate species (a Scaly-breasted Munia) is acoustically detected but
    excluded by the location filter — exactly the case the always-include list
    is for. American Robin stands in for "what the location filter does allow".
    """

    MUNIA = "Lonchura punctulata_Scaly-breasted Munia"
    MUNIA_SCI = "Lonchura punctulata"
    ROBIN = "Turdus migratorius_American Robin"

    def _detected_names(
        self,
        monkeypatch,
        *,
        allowed_species,
        blocked_species,
        included_species,
        location_allows,
        candidate_label=MUNIA,
    ):
        """Run process_audio_file with one detected candidate and return the
        scientific names that survive filtering."""
        from model_service import inference_server
        from model_service.base_model import ChunkPrediction
        from model_service.location_filter import LocationContext

        model = MagicMock()
        model.name = "birdnet"
        model.version = "2.4"
        model.sample_rate = 48000
        model.chunk_length_seconds = 3.0
        model.get_ebird_code.return_value = "lobmun"
        model.predict_chunk.return_value = ChunkPrediction(
            raw_top3=((candidate_label, 0.9),),
            candidates=((candidate_label, 0.9),),
        )

        # Location filter is active but does NOT allow the candidate species.
        location_filter = MagicMock()
        location_filter.filter.return_value = LocationContext(
            source="meta_model_v2.4",
            threshold=0.03,
            allowed_species=frozenset(location_allows),
            probabilities={},
        )

        monkeypatch.setattr(
            inference_server,
            "split_audio",
            lambda *args, **kwargs: [np.zeros(144000, dtype=np.float32)],
        )

        results = inference_server.process_audio_file(
            model=model,
            location_filter=location_filter,
            audio_file_path="/tmp/20240615_103000.wav",
            lat=29.76,
            lon=-95.37,
            sensitivity=0.75,
            cutoff=0.60,
            overlap=0.0,
            recording_length=9.0,
            allowed_species=allowed_species,
            blocked_species=blocked_species,
            included_species=included_species,
        )
        return [r["scientific_name"] for r in results]

    @pytest.mark.parametrize('saved, detected', [
        ("Dryobates villosus", "Leuconotopicus villosus"),   # saved under V2.4, now on V3
        ("Leuconotopicus villosus", "Dryobates villosus"),   # and back
    ])
    def test_lists_match_a_species_under_its_other_scientific_name(
            self, monkeypatch, saved, detected):
        label = f"{detected}_Hairy Woodpecker"
        lists = {'allowed_species': [], 'blocked_species': [], 'included_species': []}

        def names(location_allows, **kwargs):
            return self._detected_names(monkeypatch, **{**lists, **kwargs},
                                        location_allows=location_allows, candidate_label=label)

        assert names({label}, blocked_species=[saved]) == []
        assert names({self.ROBIN}, allowed_species=[saved]) == [detected]
        assert names({self.ROBIN}, included_species=[saved]) == [detected]

    def test_included_species_overrides_location_filter(self, monkeypatch):
        """A species the location filter excludes is kept when always-included."""
        names = self._detected_names(
            monkeypatch,
            allowed_species=[],
            blocked_species=[],
            included_species=[self.MUNIA_SCI],
            location_allows={self.ROBIN},
        )
        assert names == [self.MUNIA_SCI]

    def test_dropped_without_include(self, monkeypatch):
        """Control: the same species is dropped when not always-included."""
        names = self._detected_names(
            monkeypatch,
            allowed_species=[],
            blocked_species=[],
            included_species=[],
            location_allows={self.ROBIN},
        )
        assert names == []

    def test_blocked_beats_included(self, monkeypatch):
        """Blocked always wins, even over the always-include list."""
        names = self._detected_names(
            monkeypatch,
            allowed_species=[],
            blocked_species=[self.MUNIA_SCI],
            included_species=[self.MUNIA_SCI],
            location_allows={self.ROBIN},
        )
        assert names == []

    def test_included_is_noop_under_allowed_whitelist(self, monkeypatch):
        """An active Allowed whitelist takes precedence; include is inert."""
        names = self._detected_names(
            monkeypatch,
            allowed_species=["Turdus migratorius"],  # whitelist active; munia not on it
            blocked_species=[],
            included_species=[self.MUNIA_SCI],
            location_allows={self.ROBIN},
        )
        assert names == []
