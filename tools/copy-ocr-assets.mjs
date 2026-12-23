import { copyFileSync, mkdirSync, rmSync } from "node:fs";

// The on-device label reader loads these from our own origin. The three
// cores cover phones with relaxed SIMD, SIMD, and neither; a phone
// downloads only the one it supports.
const out = "public/ocr";
const files = [
  "tesseract.js/dist/worker.min.js",
  "tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const file of files) {
  copyFileSync(`node_modules/${file}`, `${out}/${file.split("/").pop()}`);
}
