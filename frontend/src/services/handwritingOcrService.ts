import './onnxRuntime'
import type { Florence2Processor, Tensor } from '@huggingface/transformers'

export type HandwritingOcrModel = 'pp-ocrv5-mobile' | 'florence-2-base'

const FLORENCE_MODEL_ID = 'onnx-community/Florence-2-base'
const READY_KEYS: Record<HandwritingOcrModel, string> = {
  'pp-ocrv5-mobile': 'nomi-model-ready:PP-OCRv5-mobile',
  'florence-2-base': `nomi-model-ready:${FLORENCE_MODEL_ID}:q4`,
}
const PADDLE_MODEL_CACHE = 'nomi-pp-ocr-models-v1'
const MAX_IMAGE_SIDE = 2000
type ProgressHandler = (message: string) => void
type ModelProgress = { status?: string; progress?: number; file?: string }
type FlorenceRunner = (image: HTMLCanvasElement) => Promise<string>
type PaddleRunner = (image: HTMLCanvasElement) => Promise<string>

const pipelinePromises: Partial<Record<HandwritingOcrModel, Promise<(image: HTMLCanvasElement) => Promise<string>>>> = {}

async function createFlorencePipeline(onProgress: ProgressHandler): Promise<FlorenceRunner> {
  const { AutoProcessor, Florence2ForConditionalGeneration, load_image } = await import('@huggingface/transformers')
  const progress_callback = ({ status, progress, file }: ModelProgress) => {
    if (status === 'progress_total' && typeof progress === 'number') {
      onProgress(`Downloading handwriting model: ${Math.round(progress)}%`)
    } else if (status === 'progress' && typeof progress === 'number') {
      onProgress(`Downloading ${file ?? 'handwriting model'}: ${Math.round(progress)}%`)
    } else if (status === 'initiate') {
      onProgress(`Preparing ${file ?? 'handwriting model'}…`)
    }
  }
  const model = await Florence2ForConditionalGeneration.from_pretrained(FLORENCE_MODEL_ID, {
    dtype: 'q4',
    device: 'wasm',
    progress_callback,
  })
  const processor = await AutoProcessor.from_pretrained(FLORENCE_MODEL_ID, { progress_callback }) as Florence2Processor

  return async canvas => {
    const image = await load_image(canvas)
    const task = '<OCR_WITH_REGION>'
    const inputs = await processor(image, processor.construct_prompts(task))
    const output = await model.generate({ ...inputs, max_new_tokens: 512 })
    const ids = ((output as { sequences?: Tensor }).sequences ?? output) as Tensor
    const generated = processor.batch_decode(ids, { skip_special_tokens: false })[0]
    const processed = processor.post_process_generation(generated, task, image.size)[task]
    if (typeof processed === 'string') return processed.trim()
    if (!Array.isArray(processed.labels)) return ''

    return processed.labels
      .map((text, index) => {
        const box = processed.quad_boxes[index] as number[] | undefined
        const x = box ? (box[0] + box[2] + box[4] + box[6]) / 4 : 0
        const y = box ? (box[1] + box[3] + box[5] + box[7]) / 4 : index
        return { text, x, y }
      })
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map(line => line.text.trim())
      .filter(Boolean)
      .join('\n')
  }
}

async function fetchPaddleModel(input: RequestInfo | URL, init: RequestInit | undefined, onProgress: ProgressHandler) {
  const request = new Request(input, init)
  if (!/PP-OCRv5_mobile_(?:det|rec)_onnx_infer\.tar$/.test(new URL(request.url).pathname)) return fetch(request)

  const cache = typeof caches === 'undefined' ? null : await caches.open(PADDLE_MODEL_CACHE).catch(() => null)
  const cached = await cache?.match(request)
  if (cached) {
    onProgress('Using the downloaded handwriting model.')
    return cached
  }

  onProgress('Downloading the small handwriting model…')
  const response = await fetch(request)
  if (response.ok) await cache?.put(request, response.clone()).catch(() => undefined)
  return response
}

async function createPaddlePipeline(onProgress: ProgressHandler): Promise<PaddleRunner> {
  const { PaddleOCR } = await import('@paddleocr/paddleocr-js')
  const ocr = await PaddleOCR.create({
    textDetectionModelName: 'PP-OCRv5_mobile_det',
    textRecognitionModelName: 'PP-OCRv5_mobile_rec',
    textRecognitionBatchSize: 6,
    ortOptions: { backend: 'wasm', wasmPaths: '/__paddle_ort/' },
    fetch: (input, init) => fetchPaddleModel(input, init, onProgress),
  })
  return async image => {
    const [result] = await ocr.predict(image)
    return result.items.map(item => item.text.trim()).filter(Boolean).join('\n')
  }
}

function isRepeatedDigitFailure(text: string) {
  const digits = text.replace(/\s/g, '')
  if (digits.length < 8 || !/^\d+$/.test(digits)) return false
  const counts = new Map<string, number>()
  for (const digit of digits) counts.set(digit, (counts.get(digit) ?? 0) + 1)
  return Math.max(...counts.values()) / digits.length >= 0.7
}

function getPipeline(model: HandwritingOcrModel, onProgress: ProgressHandler) {
  if (!pipelinePromises[model]) {
    const promise = (model === 'pp-ocrv5-mobile' ? createPaddlePipeline(onProgress) : createFlorencePipeline(onProgress)).then(runner => {
      try { localStorage.setItem(READY_KEYS[model], 'true') } catch { /* Storage may be unavailable in a restricted browser context. */ }
      return runner
    })
    pipelinePromises[model] = promise
    promise.catch(() => { delete pipelinePromises[model] })
  }
  return pipelinePromises[model]!
}

export const handwritingOcrService = {
  isPrepared(model: HandwritingOcrModel = 'pp-ocrv5-mobile') {
    try { return localStorage.getItem(READY_KEYS[model]) === 'true' } catch { return false }
  },

  async prepare(onProgress: ProgressHandler, model: HandwritingOcrModel = 'pp-ocrv5-mobile') {
    onProgress(model === 'pp-ocrv5-mobile' ? 'Preparing the small handwriting model. It downloads once and stays on this device.' : 'Preparing Florence handwriting recognition. It downloads once and stays on this device.')
    await getPipeline(model, onProgress)
  },

  async recognize(imageFile: File, onProgress: ProgressHandler, model: HandwritingOcrModel = 'pp-ocrv5-mobile') {
    const recognizer = await getPipeline(model, onProgress)
    const imageUrl = URL.createObjectURL(imageFile)
    try {
      const image = new Image()
      image.src = imageUrl
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error(`Could not open ${imageFile.name}.`))
      })
      const scale = Math.min(1, MAX_IMAGE_SIDE / image.naturalWidth, MAX_IMAGE_SIDE / image.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare this image for reading.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      onProgress(`Reading ${imageFile.name}…`)
      const text = await recognizer(canvas)
      if (isRepeatedDigitFailure(text)) throw new Error('I couldn’t read that handwriting clearly. Try a brighter, closer photo with the writing in focus.')
      return text
    } finally {
      URL.revokeObjectURL(imageUrl)
    }
  },

  async recognizeMultiple(files: File[], onProgress: ProgressHandler, model: HandwritingOcrModel = 'pp-ocrv5-mobile') {
    const texts: string[] = []
    for (const [index, file] of files.entries()) {
      onProgress(`Reading image ${index + 1} of ${files.length}…`)
      texts.push(await this.recognize(file, onProgress, model))
    }
    return texts
  },
}
