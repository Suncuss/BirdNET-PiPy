# BirdNET+ Geomodel assets

These files are unmodified release artifacts from BirdNET+ Geomodel V4.1,
renamed to stable application paths so existing BirdNET-PiPy installations can
upgrade without configuration changes.

- Project: https://github.com/birdnet-team/geomodel
- Release: https://github.com/birdnet-team/geomodel/releases/tag/v4.1
- Model: FP16 ONNX weights with FP32 input and output tensors
- Input: `[latitude, longitude, week]`
- Output: 17,612 independent scores (0-1, encounter rate; 0.1 is the recommended threshold) in label-file order

The exact upstream filenames, sizes, checksums, tensor contract, and source
commit are recorded in `manifest.json`. Image builds and runtime startup verify
the model, labels, and license against that manifest before enabling location
filtering.

The model weights and labels are licensed under the Apache License 2.0
(`LICENSE-MODELS.md`). `ACCEPTABLE_USE.md` is the upstream guidance on
responsible use.
