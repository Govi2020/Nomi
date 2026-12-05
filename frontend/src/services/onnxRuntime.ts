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
const WEBVIEW_MODEL_CACHE = 'nomi-local-models-v1'

async function cacheInWebView(key: string, response: Response) {
  if (typeof caches === 'undefined') return
  try {
    const cache = await caches.open(WEBVIEW_MODEL_CACHE)
    await cache.put(key, response.clone())
  } catch {
    // A browser cache quota can be unavailable; the backend cache is also tried.
  }
}

async function persistModelResponse(key: string, response: Response) {
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream'
  await Promise.allSettled([
    cacheInWebView(key, response),
    (async () => {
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
    })(),
  ])
}

async function matchWebViewCache(key: string) {
  if (typeof caches === 'undefined') return undefined
  try {
    const cache = await caches.open(WEBVIEW_MODEL_CACHE)
    return await cache.match(key)
  } catch {
    return undefined
  }
}

env.customCache = {
  async match(key) {
    try {
      return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(key)}`)
    } catch {
      const browserCached = await matchWebViewCache(key)
      if (browserCached) return browserCached
      if (key.includes('/Xenova/trocr-base-handwritten/resolve/') && key.endsWith('/onnx/decoder_model_merged_quantized.onnx')) {
        const decoderUrl = key.replace('/decoder_model_merged_quantized.onnx', '/decoder_model_quantized.onnx')
        try {
          return await apiClient.request(`/api/model-cache?key=${encodeURIComponent(decoderUrl)}`)
        } catch {
          const decoderCached = await matchWebViewCache(decoderUrl)
          if (decoderCached) return decoderCached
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
