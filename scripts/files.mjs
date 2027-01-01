const HF = 'https://huggingface.co';

// Fixed versions: [address, file, SHA-256]. To update one, change its version and hash together after checking the new file.
// scripts/check-updates.mjs tells when there is a newer version.
export const files = [
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx`, 'det/inference.onnx', 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.onnx`, 'rec/inference.onnx', 'da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.yml`, 'rec/inference.yml', '5dfeb2777f6d0db8177d8128a8acfcf6e6276dc4ac73ea3bf0dc06d6a5e85d8e'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e/inference.onnx`, 'korean/inference.onnx', '92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e/inference.yml`, 'korean/inference.yml', 'f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998'],
  [`${HF}/ogkalu/comic-text-and-bubble-detector/resolve/16e8a622f91fabc6b5b65c96d32d1183f8843546/detector-v4-s_int8.onnx`, 'bubble/detector-v4-s_int8.onnx', '5fe9e4f576e49d4e7e8b0e029d6d3cdc252abd4694113e1cae120e62c931ea79'],
  ['https://raw.githubusercontent.com/ph0ngp/CVDICT/c379d909e308343a247e51619f7839a2060a271c/CVDICT.u8', 'cvdict/CVDICT.u8', '4dde4b204193efa9c192d7f7daeab1bb579c8ccd7c41ed90d1b6caee22ba0948'],
  ['https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip', 'unihan/Unihan.zip', '4c93ea9c1f636451729a840978f1667a53886af37ba854fdcce109721c63d43e'],
];
