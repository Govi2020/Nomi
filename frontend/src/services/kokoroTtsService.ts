import { getApiRuntimeConfig } from './apiClient'

type ProgressHandler = (message: string) => void
type WorkerReply = { id: number; type: 'progress'; message: string }
  | { id: number; type: 'audio'; audio: ArrayBuffer; mimeType: string }
  | { id: number; type: 'ready' }
  | { id: number; type: 'error'; message: string }

let speechWorker: Worker | null = null
let nextRequestId = 0
const pendingRequests = new Map<number, { resolve: (value: Blob | void) => void; reject: (error: Error) => void; onProgress: ProgressHandler }>()

function getWorker() {
  if (speechWorker) return speechWorker
  const worker = new Worker(new URL('./kokoroSpeechWorker.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ type: 'configure', runtime: getApiRuntimeConfig() })
  worker.onmessage = (event: MessageEvent<WorkerReply>) => {
    const message = event.data
    const pending = pendingRequests.get(message.id)
    if (!pending) return
    if (message.type === 'progress') {
      pending.onProgress(message.message)
    } else if (message.type === 'audio') {
      pendingRequests.delete(message.id)
      pending.resolve(new Blob([message.audio], { type: message.mimeType }))
    } else if (message.type === 'ready') {
      pendingRequests.delete(message.id)
      pending.resolve()
    } else {
      pendingRequests.delete(message.id)
      pending.reject(new Error(message.message))
    }
  }
  worker.onerror = event => {
    const error = new Error(event.message || 'Kokoro voice generation stopped unexpectedly.')
    for (const pending of pendingRequests.values()) pending.reject(error)
    pendingRequests.clear()
    worker.terminate()
    if (speechWorker === worker) speechWorker = null
  }
  speechWorker = worker
  return worker
}

function request(type: 'preload' | 'generate', onProgress: ProgressHandler, text?: string, speed?: number) {
  const id = ++nextRequestId
  return new Promise<Blob | void>((resolve, reject) => {
    pendingRequests.set(id, { resolve, reject, onProgress })
    getWorker().postMessage({ id, type, text, speed })
  })
}

export async function preloadKokoro(onProgress: ProgressHandler) {
  await request('preload', onProgress)
}

export async function generateKokoroSpeech(text: string, speed: number, onProgress: ProgressHandler) {
  onProgress('Preparing a spoken reply with Kokoro...')
  const audio = await request('generate', onProgress, text, speed)
  if (!(audio instanceof Blob)) throw new Error('Kokoro did not return an audio reply.')
  return audio
}
