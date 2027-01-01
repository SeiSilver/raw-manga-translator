# Third-party notices

The code of Raw Manga Translator is under the MIT licence in `LICENSE`. The built extension also contains the parts below. They keep their own licences, whose full texts are in `licences`.

| Part | Files in the extension | Source | Licence |
|---|---|---|---|
| PP-OCRv5 (Copyright (c) 2016 PaddlePaddle Authors) | `assets/det.onnx`, `assets/rec-main.*`, `assets/rec-korean.*` | [detection](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx), [recognition](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx), [Korean](https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx) | Apache-2.0 |
| comic-text-and-bubble-detector by ogkalu | `assets/bubble.onnx` | [model](https://huggingface.co/ogkalu/comic-text-and-bubble-detector) | Apache-2.0 |
| CVDICT by Phong Phan, based on CC-CEDICT and CEDICT (Copyright (C) 1997, 1998 Paul Andrew Denisowski) | `assets/zh.json` | [CVDICT](https://github.com/ph0ngp/CVDICT), [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict) | CC BY-SA 4.0 |
| Unihan by Unicode, Inc. | `assets/zh.json` | [Unihan](https://www.unicode.org/charts/unihan.html) | Unicode-3.0 |
| onnxruntime-web by Microsoft | `vendor/*` | [onnxruntime](https://github.com/microsoft/onnxruntime) | MIT, with its own third-party notices |

Changes made:

- The models are only renamed. The `rec-*.json` files hold the character lists taken from the models' `inference.yml`.
- `assets/zh.json` is built from CVDICT with shortened meanings, Sino-Vietnamese readings from Unihan, and this project's own word lists. The result is under CC BY-SA 4.0, not MIT.

The exact versions are in `scripts/files.mjs` and `package.json`.
