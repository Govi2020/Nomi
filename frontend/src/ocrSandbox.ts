import { env } from '@huggingface/transformers'
import type { Florence2Processor, Tensor } from '@huggingface/transformers'
import { env as onnxEnv } from 'onnxruntime-web/webgpu'
import { PaddleOCR } from '@paddleocr/paddleocr-js'
import wasmModuleUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url'
import wasmBinaryUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url'

const FLORENCE_MODEL_ID = 'onnx-community/Florence-2-base'
const PADDLE_DETECTION_MODEL = 'PP-OCRv5_mobile_det'
const PADDLE_RECOGNITION_MODEL = 'PP-OCRv5_mobile_rec'
const MAX_IMAGE_SIDE = 2000
type Progress = { status?: string; progress?: number; file?: string; name?: string; loaded?: number; total?: number; files?: Record<string, { loaded: number; total: number }> }

Object.assign(onnxEnv.wasm, { wasmPaths: { mjs: wasmModuleUrl, wasm: wasmBinaryUrl } })
env.useWasmCache = true
env.useBrowserCache = true
env.useCustomCache = false

const imageInput = document.querySelector<HTMLInputElement>('#image-file')!
const loadSampleButton = document.querySelector<HTMLButtonElement>('#load-sample')!
const compareButton = document.querySelector<HTMLButtonElement>('#compare')!
const downloadLogButton = document.querySelector<HTMLButtonElement>('#download-log')!
const clearLogButton = document.querySelector<HTMLButtonElement>('#clear-log')!
const preview = document.querySelector<HTMLImageElement>('#image-preview')!
const status = document.querySelector<HTMLParagraphElement>('#status')!
const florenceResult = document.querySelector<HTMLPreElement>('#florence-result')!
const paddleResult = document.querySelector<HTMLPreElement>('#paddle-result')!
const logView = document.querySelector<HTMLPreElement>('#log')!
const cropPreviews = document.querySelector<HTMLDivElement>('#crop-previews')!
const logEntries: string[] = []
let selectedFile: File | null = null
let imageUrl: string | null = null
let florencePromise: Promise<(image: HTMLCanvasElement) => Promise<string>> | null = null
type PaddleRunner = Awaited<ReturnType<typeof PaddleOCR.create>>
let paddlePromise: Promise<PaddleRunner> | null = null

function log(message: string, detail?: unknown) {
  const line = `${new Date().toLocaleTimeString()} ${message}${detail === undefined ? '' : ` ${JSON.stringify(detail)}`}`
  logEntries.push(line)
  logView.textContent = logEntries.join('\n')
  logView.scrollTop = logView.scrollHeight
  console.info('[OCR sandbox]', line)
  downloadLogButton.disabled = false
}

function handleModelProgress(event: Progress) {
  if (event.status === 'progress_total' && typeof event.progress === 'number') {
    status.textContent = `Downloading model files: ${Math.round(event.progress)}% overall`
  } else if (event.status === 'progress' && typeof event.progress === 'number') {
    status.textContent = `Downloading ${event.file ?? 'model file'}: ${Math.round(event.progress)}%`
  } else if (event.status === 'initiate') {
    status.textContent = `Preparing ${event.file ?? 'model file'}…`
  }
  if (event.status !== 'progress' || (typeof event.progress === 'number' && Math.round(event.progress) % 10 === 0)) {
    log('model-progress', event)
  }
}

function createFlorencePipeline(onProgress: (event: Progress) => void) {
  if (!florencePromise) {
    florencePromise = (async () => {
      const { AutoProcessor, Florence2ForConditionalGeneration, load_image } = await import('@huggingface/transformers')
      const model = await Florence2ForConditionalGeneration.from_pretrained(FLORENCE_MODEL_ID, {
        dtype: 'q4',
        device: 'wasm',
        progress_callback: onProgress,
      })
      const processor = await AutoProcessor.from_pretrained(FLORENCE_MODEL_ID, { progress_callback: onProgress }) as Florence2Processor
      return async (canvas: HTMLCanvasElement) => {
        const image = await load_image(canvas)
        const task = '<OCR_WITH_REGION>'
        const modelInputs = await processor(image, processor.construct_prompts(task))
        const output = await model.generate({ ...modelInputs, max_new_tokens: 512 })
        const ids = ((output as { sequences?: Tensor }).sequences ?? output) as Tensor
        const generated = processor.batch_decode(ids, { skip_special_tokens: false })[0]
        const processed = processor.post_process_generation(generated, task, image.size)[task]
        if (typeof processed === 'string') return processed.trim()
        if (!Array.isArray(processed.labels)) return ''
        return processed.labels
          .map((text, index) => {
            const box = processed.quad_boxes[index] as number[] | undefined
            return { text, x: box ? (box[0] + box[2] + box[4] + box[6]) / 4 : 0, y: box ? (box[1] + box[3] + box[5] + box[7]) / 4 : index }
          })
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map(line => line.text.trim())
          .filter(Boolean)
          .join('\n')
      }
    })()
    florencePromise.catch(() => { florencePromise = null })
  }
  return florencePromise
}

function createPaddlePipeline() {
  if (!paddlePromise) {
    paddlePromise = PaddleOCR.create({
      textDetectionModelName: PADDLE_DETECTION_MODEL,
      textRecognitionModelName: PADDLE_RECOGNITION_MODEL,
      textRecognitionBatchSize: 6,
      ortOptions: { backend: 'wasm', wasmPaths: '/__paddle_ort/' },
      fetch: async (input, init) => {
        const response = await fetch(input, init)
        if (!response.ok || !response.body) return response
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
        const total = Number(response.headers.get('content-length'))
        let loaded = 0
        const reader = response.body.getReader()
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            const chunk = await reader.read()
            if (chunk.done) return controller.close()
            loaded += chunk.value.byteLength
            const size = `${(loaded / 1024 / 1024).toFixed(1)} MB${total ? ` / ${(total / 1024 / 1024).toFixed(1)} MB` : ''}`
            status.textContent = `Downloading PP-OCRv5 Mobile: ${size}`
            controller.enqueue(chunk.value)
          },
          cancel(reason) { return reader.cancel(reason) },
        })
        log('paddle-model-download', { url, totalBytes: total || null })
        return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
      },
    }).then(ocr => {
      log('paddle-model-ready', ocr.getInitializationSummary())
      return ocr
    })
    paddlePromise.catch(() => { paddlePromise = null })
  }
  return paddlePromise!
}

async function loadImage(file: File) {
  if (imageUrl) URL.revokeObjectURL(imageUrl)
  imageUrl = URL.createObjectURL(file)
  preview.src = imageUrl
  await new Promise<void>((resolve, reject) => {
    preview.onload = () => resolve()
    preview.onerror = () => reject(new Error(`Could not open ${file.name}.`))
  })
  const scale = Math.min(1, MAX_IMAGE_SIDE / preview.naturalWidth, MAX_IMAGE_SIDE / preview.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(preview.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(preview.naturalHeight * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Could not prepare this image for reading.')
  context.drawImage(preview, 0, 0, canvas.width, canvas.height)
  return canvas
}

imageInput.addEventListener('change', () => {
  selectedFile = imageInput.files?.[0] ?? null
  compareButton.disabled = !selectedFile
  preview.hidden = !selectedFile
  florenceResult.textContent = selectedFile ? `${selectedFile.name} is ready.` : 'Select an image to start.'
  paddleResult.textContent = 'Waiting for comparison.'
  if (selectedFile) log('image-selected', { name: selectedFile.name, bytes: selectedFile.size, type: selectedFile.type })
})

async function loadWorkspaceSample() {
  loadSampleButton.disabled = true
  try {
    const response = await fetch('/__ocr_sample.jpg')
    if (!response.ok) throw new Error('The workspace sample image is not available; choose an image file instead.')
    const blob = await response.blob()
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'images.jpg', { type: 'image/jpeg' }))
    imageInput.files = transfer.files
    imageInput.dispatchEvent(new Event('change'))
    log('workspace-sample-loaded', { name: 'images.jpg', bytes: blob.size })
  } catch (error) {
    log('workspace-sample-error', String(error))
  } finally {
    loadSampleButton.disabled = false
  }
}

loadSampleButton.addEventListener('click', () => void loadWorkspaceSample())

if (new URLSearchParams(location.search).has('sample')) void loadWorkspaceSample()

compareButton.addEventListener('click', async () => {
  if (!selectedFile || compareButton.disabled) return
  compareButton.disabled = true
  imageInput.disabled = true
  florenceResult.textContent = 'Waiting for PP-OCRv5 to finish…'
  paddleResult.textContent = 'Preparing image…'
  const startedAt = performance.now()
  try {
    const canvas = await loadImage(selectedFile)
    log('image-prepared', { name: selectedFile.name, width: canvas.width, height: canvas.height, model: FLORENCE_MODEL_ID, mode: 'whole-page' })
    log('page-input', { mode: 'whole-page', dimensions: [[canvas.width, canvas.height]] })
    cropPreviews.replaceChildren(...[canvas].map(input => {
      const figure = document.createElement('figure')
      const image = document.createElement('img')
      image.src = input.toDataURL('image/png')
      image.alt = 'Whole page input'
      const caption = document.createElement('figcaption')
      caption.textContent = `Whole page · ${input.width} × ${input.height}`
      figure.append(image, caption)
      return figure
    }))
    try {
      paddleResult.textContent = 'Preparing PP-OCRv5 Mobile…'
      const startedLoading = performance.now()
      const ocr = await createPaddlePipeline()
      log('paddle-load-ready', { elapsedMs: Math.round(performance.now() - startedLoading) })
      const [recognized] = await ocr.predict(canvas)
      const text = recognized.items.map(item => item.text.trim()).filter(Boolean).join('\n')
      paddleResult.textContent = text || '(No text recognized.)'
      status.textContent = 'Comparison complete. Both results remain on this device.'
      log('recognition-complete', { model: `${PADDLE_DETECTION_MODEL} + ${PADDLE_RECOGNITION_MODEL}`, elapsedMs: recognized.metrics.totalMs, detectedLines: recognized.metrics.detectedBoxes, text })
    } catch (error) {
      status.textContent = 'PP-OCRv5 failed. See the log below.'
      paddleResult.textContent = error instanceof Error ? error.message : String(error)
      log('paddle-error', error instanceof Error ? { message: error.message, stack: error.stack } : String(error))
    }

    try {
      florenceResult.textContent = 'Preparing Florence-2 Base…'
      const startedLoading = performance.now()
      const recognize = await createFlorencePipeline(handleModelProgress)
      log('model-load-ready', { model: FLORENCE_MODEL_ID, elapsedMs: Math.round(performance.now() - startedLoading) })
      const text = await recognize(canvas)
      florenceResult.textContent = text || '(No text recognized.)'
      log('recognition-complete', { model: FLORENCE_MODEL_ID, elapsedMs: Math.round(performance.now() - startedAt), text })
    } catch (error) {
      florenceResult.textContent = error instanceof Error ? error.message : String(error)
      log('florence-error', String(error))
    }
  } catch (error) {
    status.textContent = 'Recognition failed. See the log below.'
    florenceResult.textContent = error instanceof Error ? error.message : String(error)
    log('recognition-error', error instanceof Error ? { message: error.message, stack: error.stack } : String(error))
  } finally {
    compareButton.disabled = !selectedFile
    imageInput.disabled = false
  }
})

downloadLogButton.addEventListener('click', () => {
  const file = new Blob([logEntries.join('\n')], { type: 'text/plain' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = `nomi-ocr-sandbox-${new Date().toISOString().replaceAll(':', '-')}.log.txt`
  link.click()
  URL.revokeObjectURL(url)
})

clearLogButton.addEventListener('click', () => {
  logEntries.length = 0
  logView.textContent = ''
  downloadLogButton.disabled = true
  log('log-cleared')
})

log('sandbox-ready', { models: [FLORENCE_MODEL_ID, `${PADDLE_DETECTION_MODEL} + ${PADDLE_RECOGNITION_MODEL}`], input: 'same whole-page photo' })
