import './onnxRuntime'

const MODEL_ID = 'Xenova/trocr-base-handwritten'
const MODEL_REVISION = 'e301d1c4c4d4ece88f164518eb7aee07062eaca2'
const MODEL_READY_KEY = `nomi-model-ready:${MODEL_ID}@${MODEL_REVISION}`
type ProgressHandler = (message: string) => void
type ModelProgress = { status?: string; progress?: number; file?: string; name?: string }
type OcrPipeline = (image: HTMLCanvasElement) => Promise<Array<{ generated_text: string }> | { generated_text: string }>

let pipelinePromise: Promise<OcrPipeline> | null = null

async function createPipeline(onProgress: ProgressHandler): Promise<OcrPipeline> {
  const { pipeline } = await import('@huggingface/transformers')
  const progress_callback = ({ status, progress, file, name }: ModelProgress) => {
    onProgress(typeof progress === 'number'
      ? `Downloading handwriting model: ${Math.round(progress)}%`
      : status === 'initiate' ? `Preparing ${file ?? name ?? 'handwriting model'}…` : 'Preparing handwriting model…')
  }
  // The combined decoder fails ONNX session validation; onnxRuntime routes its q8 file to the separate decoder.
  const recognizer = await pipeline('image-to-text', MODEL_ID, {
    dtype: 'q8',
    device: 'wasm',
    revision: MODEL_REVISION,
    progress_callback,
  })
  return async image => {
    const result = await recognizer(image)
    return result as Array<{ generated_text: string }> | { generated_text: string }
  }
}

function markModelReady() {
  try { localStorage.setItem(MODEL_READY_KEY, 'true') } catch { /* Storage may be unavailable in a restricted browser context. */ }
}

function getPipeline(onProgress: ProgressHandler) {
  if (!pipelinePromise) {
    pipelinePromise = createPipeline(onProgress).then(recognizer => {
      markModelReady()
      return recognizer
    })
    pipelinePromise.catch(() => { pipelinePromise = null })
  }
  return pipelinePromise
}

export const trOCRService = {
  isPrepared() {
    try { return localStorage.getItem(MODEL_READY_KEY) === 'true' } catch { return false }
  },

  async prepare(onProgress: ProgressHandler) {
    onProgress('Preparing the handwriting model. It downloads once and stays on this device.')
    await getPipeline(onProgress)
  },

  async recognize(imageFile: File, onProgress: ProgressHandler) {
    const recognizer = await getPipeline(onProgress)
    const imageUrl = URL.createObjectURL(imageFile)
    try {
      const image = new Image()
      image.src = imageUrl
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error(`Could not open ${imageFile.name}.`))
      })
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare this image for reading.')
      context.drawImage(image, 0, 0)
      onProgress(`Reading ${imageFile.name}…`)
      const result = await recognizer(canvas)
      return (Array.isArray(result) ? result.map(item => item.generated_text).join('\n') : result.generated_text).trim()
    } finally {
      URL.revokeObjectURL(imageUrl)
    }
  },

  async recognizeMultiple(files: File[], onProgress: ProgressHandler) {
    const texts: string[] = []
    for (const [index, file] of files.entries()) {
      onProgress(`Reading image ${index + 1} of ${files.length}…`)
      texts.push(await this.recognize(file, onProgress))
    }
    return texts
  },
}
