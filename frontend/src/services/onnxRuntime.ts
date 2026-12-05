import { env } from '@huggingface/transformers'
import wasmModuleUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.mjs?url'
import wasmBinaryUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm?url'

Object.assign(env.backends.onnx, {
  wasm: {
    ...env.backends.onnx.wasm,
    wasmPaths: {
      mjs: wasmModuleUrl,
      wasm: wasmBinaryUrl,
    },
  },
})
