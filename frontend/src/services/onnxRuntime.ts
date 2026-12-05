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
env.customCache = {
  async match(key) {
    try {
      return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(key)}`)
    } catch {
      return undefined
    }
  },
  async put(key, response) {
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
  },
}
