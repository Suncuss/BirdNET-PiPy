"""Tests for BirdNetV3Model prediction and ONNX inference."""

import threading
from unittest.mock import MagicMock

import numpy as np
import pytest


class TestBirdNetV3ModelProperties:
    """Test BirdNetV3Model properties."""

    def test_properties(self):
        """Verify name, version, sample_rate, and chunk_length."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)
        assert model.name == "birdnet"
        assert model.version == "3.0.1"
        assert model.sample_rate == 32000
        assert model.chunk_length_seconds == 3.0


class TestBirdNetV3ModelPredict:
    """Test BirdNetV3Model.predict() method."""

    @pytest.fixture
    def mock_v3_model(self):
        """Create a BirdNetV3Model with mocked ONNX session."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)
        model.model_path = "/fake/model.onnx"
        model.labels_path = "/fake/labels.csv"

        # Create mock ONNX session
        model._session = MagicMock()
        model._input_name = "input"
        model._prediction_output_name = "predictions"

        model._set_labels([
            ("Turdus migratorius", "American Robin", "Aves"),
            ("Cardinalis cardinalis", "Northern Cardinal", "Aves"),
            ("Cyanocitta cristata", "Blue Jay", "Aves"),
            ("Corvus brachyrhynchos", "American Crow", "Aves"),
        ])
        model._ebird_codes = {}
        model._inference_lock = threading.Lock()

        return model

    def test_predict_returns_sorted_results(self, mock_v3_model):
        """Test predict returns results sorted by confidence descending."""
        # V3.0 predictions are already probabilities.
        predictions = np.array([[0.3, 0.8, 0.1, 0.5]])  # Robin, Cardinal, BlueJay, Crow
        mock_v3_model._session.run.return_value = [predictions]

        audio_chunk = np.zeros(96000, dtype=np.float32)  # 3 seconds at 32kHz
        results = mock_v3_model.predict(audio_chunk, sensitivity=1.0, cutoff=0.0)

        # Results should be sorted by confidence descending
        assert len(results) == 4
        confidences = [r[1] for r in results]
        assert confidences == sorted(confidences, reverse=True)

        # Cardinal should be first (highest prob)
        assert results[0][0] == "Cardinalis cardinalis_Northern Cardinal"
        assert mock_v3_model._session.run.call_args.args[0] == ["predictions"]

    def test_predict_applies_cutoff(self, mock_v3_model):
        """Test predict filters out results below cutoff threshold."""
        predictions = np.array([[0.9, 0.3, 0.05, 0.1]])
        mock_v3_model._session.run.return_value = [predictions]

        audio_chunk = np.zeros(96000, dtype=np.float32)

        # High cutoff should filter most results
        results = mock_v3_model.predict(audio_chunk, sensitivity=1.0, cutoff=0.5)

        # Only high confidence results should remain
        assert len(results) == 1
        assert results[0][0] == "Turdus migratorius_American Robin"
        for _label, confidence in results:
            assert confidence >= 0.5

    @pytest.fixture
    def model_with_person(self, mock_v3_model):
        mock_v3_model._set_labels([
            ("Turdus migratorius", "American Robin", "Aves"),
            ("Homo sapiens", "Human", "Mammalia"),
            ("Engine", "Engine", "Anthropogenic"),
        ])
        return mock_v3_model

    @pytest.mark.parametrize('sensitivity', [0.5, 1.0, 1.5])
    def test_privacy_filter_uses_its_own_threshold(self, model_with_person, sensitivity):
        """V3.0 scores people low, so a voice far below the detection cutoff
        still discards the chunk, whatever the sensitivity."""
        model_with_person._session.run.return_value = [np.array([[0.9, 0.08, 0.0]], dtype=np.float32)]

        prediction = model_with_person.predict_chunk(
            np.zeros(96000, dtype=np.float32), sensitivity=sensitivity, cutoff=0.6)

        assert prediction.candidates == ()
        assert prediction.human_detected is True

    def test_privacy_filter_ignores_background_human_scores(self, model_with_person):
        model_with_person._session.run.return_value = [np.array([[0.8, 0.05, 0.0]])]

        prediction = model_with_person.predict_chunk(
            np.zeros(96000, dtype=np.float32), sensitivity=1.0, cutoff=0.5)

        assert prediction.candidates == (("Turdus migratorius_American Robin", pytest.approx(0.8)),)
        assert prediction.human_detected is False

    def test_non_animal_sounds_are_never_reported(self, model_with_person):
        model_with_person._session.run.return_value = [np.array([[0.7, 0.0, 0.95]])]

        results = model_with_person.predict(np.zeros(96000, dtype=np.float32), cutoff=0.1)

        assert [label for label, _ in results] == ["Turdus migratorius_American Robin"]

    def test_sensitivity_scaling(self, mock_v3_model):
        """Test probs^(1/sensitivity) math: 1.0 is no-op, >1.0 boosts, <1.0 reduces."""
        # Use a moderate probability for clear sensitivity effect
        predictions = np.array([[0.5, 0.3, 0.1, 0.05]])
        mock_v3_model._session.run.return_value = [predictions]

        audio_chunk = np.zeros(96000, dtype=np.float32)

        # Sensitivity = 1.0 should be (near) no-op
        results_default = mock_v3_model.predict(audio_chunk, sensitivity=1.0, cutoff=0.0)
        conf_default = results_default[0][1]
        assert abs(conf_default - 0.5) < 0.01

        # Sensitivity > 1.0 should boost confidence (prob^(1/2) > prob for prob < 1)
        mock_v3_model._session.run.return_value = [predictions.copy()]
        results_high = mock_v3_model.predict(audio_chunk, sensitivity=2.0, cutoff=0.0)
        conf_high = results_high[0][1]
        assert conf_high > conf_default

        # Sensitivity < 1.0 should reduce confidence (prob^2 < prob for prob < 1)
        mock_v3_model._session.run.return_value = [predictions.copy()]
        results_low = mock_v3_model.predict(audio_chunk, sensitivity=0.5, cutoff=0.0)
        conf_low = results_low[0][1]
        assert conf_low < conf_default

    def test_predict_raises_if_model_not_loaded(self):
        """Test predict raises RuntimeError if model not loaded."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)
        model._session = None
        model._inference_lock = threading.Lock()

        audio_chunk = np.zeros(96000, dtype=np.float32)

        with pytest.raises(RuntimeError, match="Model not loaded"):
            model.predict(audio_chunk)

    def test_predict_thread_safety(self, mock_v3_model):
        """Test that predict uses lock for thread-safe inference."""
        predictions = np.array([[0.5, 0.3, 0.1, 0.05]])
        mock_v3_model._session.run.return_value = [predictions]

        audio_chunk = np.zeros(96000, dtype=np.float32)
        results = []
        errors = []

        def run_predict():
            try:
                r = mock_v3_model.predict(audio_chunk, sensitivity=1.0, cutoff=0.0)
                results.append(r)
            except Exception as e:
                errors.append(e)

        threads = [threading.Thread(target=run_predict) for _ in range(5)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()

        assert len(errors) == 0
        assert len(results) == 5


class TestBirdNetV3ModelLabels:
    def test_get_labels_requires_validated_load(self):
        """Labels cannot bypass the V3.0 release validation path."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)
        model._labels = None

        with pytest.raises(RuntimeError, match="Call load"):
            model.get_labels()


class TestBirdNetV3ModelFilterByLocation:
    """Test BirdNetV3Model location filtering."""

    def test_filter_by_location_returns_none(self):
        """V3.0 has no meta-model, so filter_by_location should return None."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)

        result = model.filter_by_location(42.0, -76.0, 25)
        assert result is None

    def test_filter_by_location_returns_none_with_threshold(self):
        """V3.0 filter_by_location returns None even with explicit threshold."""
        from model_service.birdnet_v3_model import BirdNetV3Model

        model = BirdNetV3Model.__new__(BirdNetV3Model)

        result = model.filter_by_location(42.0, -76.0, 25, threshold=0.05)
        assert result is None
