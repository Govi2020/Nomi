import { env } from '@huggingface/transformers'
import { apiClient } from './apiClient'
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

env.useBrowserCache = false
env.useCustomCache = true
async function persistModelResponse(key: string, response: Response) {
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream'
  try {
    const body = response.clone().body ?? await response.clone().arrayBuffer()
    await apiClient.request(
      `/api/model-cache?key=${encodeURIComponent(key)}&content_type=${encodeURIComponent(contentType)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body,
        duplex: 'half',
      } as RequestInit & { duplex: 'half' },
    )
  } catch {
    // Keep model loading available if persistent caching is temporarily unavailable.
  }
}

env.customCache = {
  async match(key) {
    try {
      return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(key)}`)
    } catch {
      if (key.includes('/Xenova/trocr-base-handwritten/resolve/') && key.endsWith('/onnx/decoder_model_merged_quantized.onnx')) {
        const decoderUrl = key.replace('/decoder_model_merged_quantized.onnx', '/decoder_model_quantized.onnx')
        try {
          return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(decoderUrl)}`)
        } catch {
          try {
            const response = await fetch(decoderUrl)
            if (response.ok) {
              void persistModelResponse(key, response)
              return response
            }
          } catch {
            // The model loader can report the remote download failure.
          }
        }
      }
      return undefined
    }
  },
  async put(key, response) {
    await persistModelResponse(key, response)
  },
}
