"""BirdNET+ V3.0 model implementation (ONNX Runtime)."""

import logging
import threading

import numpy as np

from .base_model import BirdDetectionModel, ChunkPrediction
from .birdnet_v3_assets import BIRDNET_V3_VERSION, load_validated_birdnet_v3
from .label_utils import NON_ANIMAL_GROUPS, is_human_label

logger = logging.getLogger(__name__)

# V3.0 scores people far lower than V2.4 does, so the detection cutoff alone
# would let voices through. Compared with the raw score, whatever the user's
# sensitivity: in station clips checked by ear, every one with a person reached
# 0.08 and no bird or background clip reached 0.05.
HUMAN_SCORE_THRESHOLD = 0.08


class BirdNetV3Model(BirdDetectionModel):
    """BirdNET+ V3.0 bird detection model (ONNX, 11.7K species, 32kHz).

    Key differences from V2.4:
    - 11.7K species (vs 6K)
    - 32kHz sample rate (vs 48kHz)
    - ONNX Runtime inference (vs TFLite)
    - No meta-model for location filtering
    - Output is already probabilities (no sigmoid needed)

    People are privacy-filtered at HUMAN_SCORE_THRESHOLD, below the detection
    cutoff. The 16 non-animal classes (gun, engine, music, ...) are never
    reported.
    """

    MODEL_NAME = "birdnet"
    MODEL_VERSION = BIRDNET_V3_VERSION
    SAMPLE_RATE = 32000
    CHUNK_LENGTH_SECONDS = 3.0

    def __init__(
        self,
        model_path: str,
        labels_path: str,
        manifest_path: str,
    ):
        super().__init__()
        self.model_path = model_path
        self.labels_path = labels_path
        self.manifest_path = manifest_path

        # ONNX session (lazy-loaded)
        self._session = None
        self._input_name = None
        self._prediction_output_name = None

        # Data (lazy-loaded)
        self._labels = None
        self._human_idx = None
        self._non_animal_idx = None

        # Lock for thread-safe inference
        self._inference_lock = threading.Lock()

    # =========================================================================
    # BirdDetectionModel interface
    # =========================================================================

    @property
    def name(self) -> str:
        return self.MODEL_NAME

    @property
    def version(self) -> str:
        return self.MODEL_VERSION

    @property
    def sample_rate(self) -> int:
        return self.SAMPLE_RATE

    @property
    def chunk_length_seconds(self) -> float:
        return self.CHUNK_LENGTH_SECONDS

    def load(self) -> None:
        loaded = load_validated_birdnet_v3(
            self.model_path,
            self.labels_path,
            self.manifest_path,
        )
        self._session = loaded.session
        self._input_name = loaded.manifest.input_name
        self._prediction_output_name = loaded.manifest.prediction_name
        self._set_labels(loaded.labels)

        logger.info(
            "Loaded bundled BirdNET V3.0 model",
            extra={
                "model": self.model_path,
                "version": loaded.manifest.version,
                "upstream_release": loaded.manifest.upstream_name,
                "precision": loaded.manifest.precision,
                "species": len(self._labels),
            },
        )

    def _set_labels(self, labels: list[tuple[str, str, str]]) -> None:
        """Index (scientific, common, taxon_group) rows in model output order."""
        self._labels = [f"{sci}_{common}" for sci, common, _group in labels]
        self._human_idx = np.array(
            [i for i, label in enumerate(self._labels) if is_human_label(label)], dtype=int)
        self._non_animal_idx = np.array(
            [i for i, (_sci, _common, group) in enumerate(labels)
             if group in NON_ANIMAL_GROUPS], dtype=int)

    def predict_chunk(
        self,
        audio_chunk: np.ndarray,
        sensitivity: float = 1.0,
        cutoff: float = 0.0,
        chunk_index: int | None = None
    ) -> ChunkPrediction:
        if self._session is None:
            raise RuntimeError("Model not loaded. Call load() first.")
        if self._labels is None:
            raise RuntimeError("Model labels were not initialized during load().")

        # Prepare input tensor: [1, samples] float32
        model_input = np.expand_dims(audio_chunk, 0).astype(np.float32)

        # Run inference (thread-safe)
        with self._inference_lock:
            outputs = self._session.run(
                [self._prediction_output_name],
                {self._input_name: model_input},
            )

        # Predictions are already probabilities. Selecting by name avoids relying
        # on the output tuple order, which has changed between upstream exports.
        probs = outputs[0][0].astype(np.float32)

        # Treat NaN scores as zero confidence
        np.nan_to_num(probs, copy=False, nan=0.0)

        human_detected = bool((probs[self._human_idx] >= HUMAN_SCORE_THRESHOLD).any())

        # Apply sensitivity scaling: probs^(1/sensitivity)
        if sensitivity <= 0:
            raise ValueError(f"Sensitivity must be positive, got {sensitivity}")
        probs = np.power(np.clip(probs, 1e-7, 1.0), 1.0 / sensitivity)
        probs[self._non_animal_idx] = 0.0

        # Shared post-processing: raw top-3, cutoff and the privacy filter
        return self._post_process(
            self._labels, probs, cutoff, chunk_index, human_detected=human_detected)

    def get_labels(self) -> list[str]:
        if self._labels is None:
            raise RuntimeError("Model not loaded. Call load() first.")
        return self._labels

    # filter_by_location inherited from base class (returns None)
