import './onnxRuntime'
import { setApiRuntimeConfig } from './apiClient'

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX'
const DEFAULT_VOICE = 'af_bella'
type Progress = { status: string; progress?: number; file?: string }

let modelPromise: Promise<import('kokoro-js').KokoroTTS> | null = null

function getModel(id: number) {
  if (!modelPromise) {
    modelPromise = import('kokoro-js').then(({ KokoroTTS }) => KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (progress: Progress) => {
        const message = progress.status === 'progress'
          ? `Downloading Kokoro voice model: ${Math.round(progress.progress ?? 0)}%`
          : progress.status === 'initiate'
            ? `Preparing Kokoro voice model: ${progress.file ?? 'model files'}`
            : progress.status === 'ready' ? 'Kokoro voice model is ready.' : ''
        if (message) self.postMessage({ id, type: 'progress', message })
      },
    }))
    modelPromise.catch(() => { modelPromise = null })
  }
  return modelPromise
}

self.onmessage = async (event: MessageEvent<{ id?: number; type: 'configure' | 'preload' | 'generate'; text?: string; speed?: number; runtime?: { baseUrl: string; token?: string } }>) => {
  if (event.data.type === 'configure') {
    if (event.data.runtime) setApiRuntimeConfig(event.data.runtime)
    return
  }
  const { id, type, text, speed } = event.data
  if (id === undefined) return
  try {
    const model = await getModel(id)
    if (type === 'preload') {
      self.postMessage({ id, type: 'ready' })
      return
    }
    const audio = await model.generate(text ?? '', { voice: DEFAULT_VOICE, speed })
    const blob = audio.toBlob()
    const buffer = await blob.arrayBuffer()
    self.postMessage({ id, type: 'audio', audio: buffer, mimeType: blob.type || 'audio/wav' }, { transfer: [buffer] })
  } catch (error) {
    self.postMessage({ id, type: 'error', message: error instanceof Error ? error.message : 'Kokoro could not prepare speech.' })
  }
}
