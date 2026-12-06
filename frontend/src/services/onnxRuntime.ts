import { env } from '@huggingface/transformers'
import { apiClient } from './apiClient'
import wasmModuleUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import wasmBinaryUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'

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
env.useWasmCache = true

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
    // Keep model loading available if persistent app-data storage is temporarily unavailable.
  }
}

async function matchLegacyModel(key: string) {
  if (typeof caches === 'undefined') return undefined
  for (const name of new Set(['nomi-local-models-v1', env.cacheKey])) {
    try {
      const response = await (await caches.open(name)).match(key)
      if (response) {
        await persistModelResponse(key, response.clone())
        return response
      }
    } catch {
      // Continue checking older browser caches; new downloads use the app-data folder.
    }
  }
  return undefined
}

env.customCache = {
  async match(key) {
    try {
      return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(key)}`)
    } catch {
      return matchLegacyModel(key)
    }
  },
  async put(key, response) {
    await persistModelResponse(key, response)
  },
}
