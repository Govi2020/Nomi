import './onnxRuntime'

const MODEL_ID = 'onnx-community/trocr-base-handwritten-ONNX'
const MODEL_REVISION = '86de29d71e7229d7fd116c5213bebe5bd304ffd7'
const MODEL_READY_KEY = `nomi-model-ready:${MODEL_ID}@${MODEL_REVISION}`
type ProgressHandler = (message: string) => void
type ModelProgress = { status?: string; progress?: number }
type OcrPipeline = (image: HTMLCanvasElement, options?: { max_new_tokens: number; no_repeat_ngram_size: number; repetition_penalty: number; use_cache: boolean }) => Promise<Array<{ generated_text: string }> | { generated_text: string }>

let pipelinePromise: Promise<OcrPipeline> | null = null

async function createPipeline(onProgress: ProgressHandler): Promise<OcrPipeline> {
  const { pipeline } = await import('@huggingface/transformers')
  const progress_callback = ({ status, progress }: ModelProgress) => {
    if (status === 'progress_total' && typeof progress === 'number') {
      onProgress(`Downloading handwriting model: ${Math.round(progress)}%`)
    } else if (status === 'initiate') {
      onProgress('Preparing handwriting model files…')
    }
  }
  const recognizer = await pipeline('image-to-text', MODEL_ID, {
    dtype: 'int8',
    device: 'wasm',
    revision: MODEL_REVISION,
    progress_callback,
  })
  return async (image, options) => {
    const result = await recognizer(image, options)
    return result as Array<{ generated_text: string }> | { generated_text: string }
  }
}

function markModelReady() {
  try { localStorage.setItem(MODEL_READY_KEY, 'true') } catch { /* Storage may be unavailable in a restricted browser context. */ }
}

function isRepeatedDigitFailure(text: string) {
  const digits = text.replace(/\s/g, '')
  if (digits.length < 8 || !/^\d+$/.test(digits)) return false
  const counts = new Map<string, number>()
  for (const digit of digits) counts.set(digit, (counts.get(digit) ?? 0) + 1)
  return Math.max(...counts.values()) / digits.length >= 0.7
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

function splitHandwritingLines(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return [canvas]
  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data
  const histogram = new Uint32Array(256)
  for (let index = 0; index < pixels.length; index += 4) {
    const gray = Math.round(pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114)
    histogram[gray]++
  }
  const total = width * height
  let backgroundSum = 0
  for (let level = 0; level < 256; level++) backgroundSum += level * histogram[level]
  let backgroundWeight = 0
  let backgroundLevelSum = 0
  let bestVariance = 0
  let threshold = 175
  for (let level = 0; level < 256; level++) {
    backgroundWeight += histogram[level]
    if (!backgroundWeight) continue
    const foregroundWeight = total - backgroundWeight
    if (!foregroundWeight) break
    backgroundLevelSum += level * histogram[level]
    const meanDifference = backgroundLevelSum / backgroundWeight - (backgroundSum - backgroundLevelSum) / foregroundWeight
    const variance = backgroundWeight * foregroundWeight * meanDifference * meanDifference
    if (variance > bestVariance) { bestVariance = variance; threshold = level }
  }

  const rowInk = new Uint32Array(height)
  for (let y = 0; y < height; y++) {
    let count = 0
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      const gray = pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114
      if (gray < threshold) count++
    }
    // Ignore ruled notebook lines that span almost the full page width.
    rowInk[y] = count > width * 0.55 ? 0 : count
  }
  const minInk = Math.max(3, Math.round(width * 0.002))
  const mergeGap = Math.max(3, Math.min(18, Math.round(height * 0.004)))
  const bands: Array<[number, number]> = []
  let start = -1
  let lastInk = -1
  for (let y = 0; y < height; y++) {
    if (rowInk[y] >= minInk) {
      if (start < 0) start = y
      if (lastInk >= 0 && y - lastInk > mergeGap + 1) {
        bands.push([start, lastInk + 1])
        start = y
      }
      lastInk = y
    }
  }
  if (start >= 0 && lastInk >= start) bands.push([start, lastInk + 1])
  const lines = bands.filter(([top, bottom]) => bottom - top >= Math.max(5, height * 0.004)).slice(0, 120)
  if (lines.length < 2) return [canvas]

  return lines.map(([top, bottom]) => {
    let left = width
    let right = 0
    for (let x = 0; x < width; x++) {
      let count = 0
      for (let y = top; y < bottom; y++) {
        const index = (y * width + x) * 4
        if (pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114 < threshold) count++
      }
      if (count >= Math.max(1, (bottom - top) * 0.08)) { left = Math.min(left, x); right = Math.max(right, x + 1) }
    }
    const padY = Math.max(4, Math.round((bottom - top) * 0.12))
    const padX = Math.max(8, Math.round((bottom - top) * 0.25))
    const sourceTop = Math.max(0, top - padY)
    const sourceLeft = Math.max(0, left - padX)
    const sourceRight = Math.min(width, right + padX)
    const crop = document.createElement('canvas')
    crop.width = Math.max(1, sourceRight - sourceLeft)
    crop.height = Math.min(height - sourceTop, bottom + padY - sourceTop)
    crop.getContext('2d')?.drawImage(canvas, sourceLeft, sourceTop, crop.width, crop.height, 0, 0, crop.width, crop.height)
    return crop
  })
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
      const scale = Math.min(1, 2000 / image.naturalWidth, 2000 / image.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare this image for reading.')
      context.drawImage(image, 0, 0)
      const lines = splitHandwritingLines(canvas)
      const recognized: string[] = []
      for (const [index, line] of lines.entries()) {
        onProgress(lines.length > 1 ? `Reading line ${index + 1} of ${lines.length} in ${imageFile.name}…` : `Reading ${imageFile.name}…`)
        const result = await recognizer(line, { max_new_tokens: 96, no_repeat_ngram_size: 2, repetition_penalty: 1.15, use_cache: false })
        recognized.push((Array.isArray(result) ? result.map(item => item.generated_text).join('\n') : result.generated_text).trim())
      }
      const text = recognized.filter(Boolean).join('\n')
      if (isRepeatedDigitFailure(text)) throw new Error('I couldn’t read that handwriting clearly. Try a brighter, closer photo with the writing in focus.')
      return text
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
