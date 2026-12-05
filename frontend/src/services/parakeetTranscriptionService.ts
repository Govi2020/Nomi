import { sanitizeTranscribedText } from '../features/diary/transcript'
import { resamplePcm } from './localTranscriptionService'
import './onnxRuntime'

const MODEL_ID = 'ysdede/parakeet-tdt-0.6b-v2-onnx-tfjs4'
type ProgressHandler = (message: string) => void
type ModelProgress = { status?: string; progress?: number; file?: string; name?: string }
type ParakeetPipeline = (audio: Float32Array, options: { chunk_length_s: number; stride_length_s: number }) => Promise<{ text: string } | Array<{ text: string }>>

let pipelinePromise: Promise<ParakeetPipeline> | null = null

function getPipeline(onProgress: ProgressHandler) {
  if (!pipelinePromise) {
    pipelinePromise = import('@huggingface/transformers').then(async ({ pipeline }) => {
      const progress_callback = (progress: ModelProgress) => {
        if (typeof progress.progress === 'number') onProgress(`Downloading Parakeet: ${Math.round(progress.progress)}%`)
        else if (progress.status === 'initiate') onProgress(`Preparing ${progress.file ?? progress.name ?? 'Parakeet'}…`)
      }
      const recognizer = await pipeline('automatic-speech-recognition', MODEL_ID, {
        device: typeof navigator !== 'undefined' && 'gpu' in navigator ? 'webgpu' : 'wasm',
        dtype: 'int8',
        progress_callback,
      })
      return async (audio, options) => {
        const result = await recognizer(audio, options)
        return Array.isArray(result) ? result.map(part => ({ text: part.text })) : { text: result.text }
      }
    })
    pipelinePromise.catch(() => { pipelinePromise = null })
  }
  return pipelinePromise
}

export async function preloadParakeet(onProgress: ProgressHandler) {
  onProgress('Preparing Parakeet for private speech recognition…')
  await getPipeline(onProgress)
}

export async function transcribeParakeet(audio: Float32Array, sampleRate: number, onProgress: ProgressHandler) {
  onProgress('Recognizing your words with Parakeet…')
  const [recognizer, resampled] = await Promise.all([getPipeline(onProgress), resamplePcm(audio, sampleRate)])
  const result = await recognizer(resampled, { chunk_length_s: 30, stride_length_s: 5 })
  return sanitizeTranscribedText(Array.isArray(result) ? result.map(part => part.text).join(' ') : result.text)
}
