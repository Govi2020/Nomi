import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type DragEvent, type MouseEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArtificialIntelligence, Brain, Check, ChevronDown, ChevronLeft, ChevronRight, Code as Code2, Compass, Feather, List, Mic, MicOff, Paperclip, Add as Plus, RotateCcw, Search, Sparkles, Underline, Cancel as X } from '../../components/icons'
import type { DiaryBlock, DiaryEntry } from '../../types'
import { aiService } from '../../services/aiService'
import { memoryService } from '../../services/memoryService'
import { preloadWhisper, transcribePcm } from '../../services/localTranscriptionService'
import { type AudioFrame, mergeOverlappingTranscript, sanitizeTranscribedText } from './transcript'
import { PageHeading } from '../../components/PageHeading'
import { energyOptions, moodOptions } from '../../services/userPreferences'
import { handwritingOcrService, type HandwritingOcrModel } from '../../services/handwritingOcrService'

function FromImageFlow({ onBack, onCreate, handwritingOcrModel }: { onBack: () => void; onCreate: (content: string) => void; handwritingOcrModel: HandwritingOcrModel }) {
  const [files, setFiles] = useState<File[]>([])
  const [texts, setTexts] = useState<string[]>([])
  const [processing, setProcessing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [showModelPrompt, setShowModelPrompt] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const [previews, setPreviews] = useState<string[]>([])

  useEffect(() => {
    const urls = files.map(file => URL.createObjectURL(file))
    setPreviews(urls)
    return () => urls.forEach(URL.revokeObjectURL)
  }, [files])

  const addFiles = (list: FileList | File[]) => {
    const images = Array.from(list).filter(file => file.type.startsWith('image/'))
    if (images.length !== list.length) setError('Choose image files such as JPG, PNG, or WebP.')
    if (images.length) setFiles(current => [...current, ...images])
  }
  const processImages = async () => {
    if (!files.length || processing) return
    setProcessing(true)
    setError('')
    try {
      setTexts(await handwritingOcrService.recognizeMultiple(files, setProgress, handwritingOcrModel))
      setProgress('Text is ready. Review it before adding it to your diary.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not read the images. Please try again.')
    } finally {
      setProcessing(false)
    }
  }
  const selectedFiles = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.currentTarget.files) addFiles(event.currentTarget.files)
    event.currentTarget.value = ''
  }
  const dropImages = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    addFiles(event.dataTransfer.files)
  }

  return <section className="page-content from-image-page">
    <button className="back-link" onClick={onBack}><ChevronLeft size={15} /> Back to diary</button>
    <header className="from-image-header"><span className="eyebrow">FROM IMAGE</span><h1>Bring handwritten notes into your diary</h1><p>Choose photos of your notes. Nomi reads them on this device, then lets you review the text.</p></header>
    {!texts.length ? <>
      <div className="from-image-dropzone" role="button" tabIndex={0} onClick={() => inputRef.current?.click()} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inputRef.current?.click() } }} onDragOver={event => event.preventDefault()} onDrop={dropImages}>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={selectedFiles} />
        <b>Choose or drop images here</b><small>JPG, PNG, and other image files · multiple images supported</small>
      </div>
      {!!files.length && <div className="from-image-previews">{files.map((file, index) => <figure className="from-image-preview" key={`${file.name}-${file.lastModified}-${index}`}>
        {previews[index] && <img src={previews[index]} alt={`Preview of ${file.name}`} />}
        <figcaption>{file.name}</figcaption><button type="button" aria-label={`Remove ${file.name}`} disabled={processing} onClick={() => setFiles(current => current.filter((_, item) => item !== index))}>Remove</button>
      </figure>)}</div>}
      <button className="from-image-primary" type="button" disabled={!files.length || processing} onClick={() => handwritingOcrService.isPrepared(handwritingOcrModel) ? void processImages() : setShowModelPrompt(true)}>{processing ? 'Reading images…' : `Read ${files.length || ''} ${files.length === 1 ? 'image' : 'images'}`}</button>
      {processing && <p className="from-image-progress" role="status">{progress}</p>}
      {showModelPrompt && <div className="from-image-model-prompt" role="alertdialog" aria-labelledby="from-image-model-title" aria-describedby="from-image-model-copy">
        <b id="from-image-model-title">Download handwriting recognition?</b>
        <p id="from-image-model-copy">Nomi needs to download the {handwritingOcrModel === 'pp-ocrv5-mobile' ? 'small default model (about 21 MB)' : 'Florence model (about 333 MB)'} once. It will be kept on this device for future entries.</p>
        <div><button type="button" onClick={() => setShowModelPrompt(false)}>Not now</button><button className="from-image-primary" type="button" onClick={() => { setShowModelPrompt(false); void processImages() }}>Download and continue</button></div>
      </div>}
    </> : <>
      <p className="from-image-progress" role="status">{progress}</p>
      {texts.map((text, index) => <label className="from-image-text-block" key={index}><span>Text from image {index + 1}</span><textarea value={text} onChange={event => setTexts(current => current.map((value, item) => item === index ? event.target.value : value))} rows={Math.min(12, Math.max(3, text.split('\n').length + 1))} /></label>)}
      <div className="from-image-actions"><button type="button" disabled={creating} onClick={() => { setTexts([]); setProgress('') }}>Choose different images</button><button className="from-image-primary" type="button" disabled={creating || !texts.some(text => text.trim())} onClick={() => { setCreating(true); onCreate(texts.filter(text => text.trim()).join('\n\n')) }}>{creating ? 'Creating…' : 'Create diary entry'}</button></div>
    </>}
    {error && <p className="from-image-error" role="alert">{error}</p>}
  </section>
}

function NotebookPreferenceSelect({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: string[]; onChange: (value: string) => void }) {
  return <details className="notebook-preference-select">
    <summary aria-label={`${label}: ${value}. Choose ${label.toLowerCase()}`}>
      <span>{value}</span>
      <ChevronDown size={15} aria-hidden="true" />
    </summary>
    <div className="notebook-preference-options" role="radiogroup" aria-label={`${label} options`}>
      {options.map(option => <label key={option} className={value === option ? 'is-selected' : ''}>
        <input type="radio" name={id} value={option} checked={value === option} onChange={() => onChange(option)} />
        <span>{option}</span>
        {value === option && <Check size={14} aria-hidden="true" />}
      </label>)}
    </div>
  </details>
}

function entryDisplayTitle(entry: DiaryEntry) {
  if (entry.title.trim()) return entry.title
  const firstLine = entry.content.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/, 1)[0] ?? ''
  const words = firstLine.split(' ').filter(Boolean)
  const title = words.slice(0, 9).join(' ').replace(/[,:;.!?]+$/, '')
  if (!title) return 'A moment from your diary'
  return `${title[0].toUpperCase()}${title.slice(1)}${words.length > 9 ? '…' : ''}`
}

function shiftBlockAnchors(blocks: DiaryBlock[], start: number, end: number, insertedLength: number) {
  const delta = insertedLength - (end - start)
  return blocks.map(block => {
    const anchor = block.anchor ?? 0
    if (anchor >= end && anchor > start) return { ...block, anchor: anchor + delta }
    if (anchor > start && anchor < end) return { ...block, anchor: start + insertedLength }
    return block
  })
}

function renderDiaryFormatting(value: string) {
  return value.split(/(<u>[\s\S]*?<\/u>|`[^`\n]+`)/g).map((part, index) => {
    if (part.startsWith('<u>') && part.endsWith('</u>')) return <span className="diary-format-underline" key={index}>{part.slice(3, -4)}</span>
    if (part.startsWith('`') && part.endsWith('`')) return <code className="diary-format-code" key={index}>{part.slice(1, -1)}</code>
    return <span key={index}>{part}</span>
  })
}

function rawOffsetForFormattedText(value: string, visibleOffset: number) {
  let raw = 0
  let visible = 0
  while (raw < value.length && visible < visibleOffset) {
    if (value.startsWith('<u>', raw)) raw += 3
    else if (value.startsWith('</u>', raw)) raw += 4
    else if (value[raw] === '`') raw += 1
    else { raw += 1; visible += 1 }
  }
  return raw
}

export function DiaryPage({ diary, selected, onSelect, onSave, loadError, defaultMood, defaultEnergy, spellCheck, editorTextSize, useMemoryForDigDeeper, autoGenerateMood, handwritingOcrModel, onDelete, showFromImage, onFromImageOpen, onFromImageClose }: { diary: DiaryEntry[]; selected: DiaryEntry | null; onSelect: (entry: DiaryEntry | null) => void; onSave: (entry: DiaryEntry) => Promise<DiaryEntry>; loadError: string; defaultMood: string; defaultEnergy: string; spellCheck: boolean; editorTextSize: number; useMemoryForDigDeeper: boolean; autoGenerateMood: boolean; handwritingOcrModel: HandwritingOcrModel; onDelete: (entry: DiaryEntry) => Promise<void>; showFromImage: boolean; onFromImageOpen: () => void; onFromImageClose: () => void }) {
  const [search, setSearch] = useState('')
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const [mediaUploadError, setMediaUploadError] = useState('')
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved')
  const [saveError, setSaveError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [feedbackError, setFeedbackError] = useState('')
  const [feedbackAction, setFeedbackAction] = useState<'dig_deeper' | 'get_perspective' | null>(null)
  const [feedbackKind, setFeedbackKind] = useState<'dig_deeper' | 'get_perspective' | null>(null)
  const [inlineDigDeeper, setInlineDigDeeper] = useState(false)
  const [showShortcuts, setShowShortcuts] = useState(false)
  const [inlinePrompt, setInlinePrompt] = useState('')
  const [moodGenerationStatus, setMoodGenerationStatus] = useState<'idle' | 'waiting' | 'generating' | 'generated' | 'failed'>('idle')
  const [pinnedQuestions, setPinnedQuestions] = useState<string[]>([])
  const [editingDiary, setEditingDiary] = useState(false)
  const cursorPositionRef = useRef(0)
  const feedbackRequestRef = useRef(0)
  const saveRequestRef = useRef(0)
  const editorRef = useRef<HTMLTextAreaElement | null>(null)
  const editorSegmentStartRef = useRef(0)
  const pendingBlockScrollRef = useRef<string | null>(null)
  const selectedEntryRef = useRef(selected)
  selectedEntryRef.current = selected
  const moodEntrySnapshotRef = useRef(selected ? { id: selected.id, title: selected.title, content: selected.content } : null)
  const autoMoodEnabledRef = useRef(autoGenerateMood)
  const inlinePromptRef = useRef(inlinePrompt)
  inlinePromptRef.current = inlinePrompt
  const globalEditorSelection = () => editorRef.current?.isConnected ? editorSegmentStartRef.current + editorRef.current.selectionStart : cursorPositionRef.current
  const focusEditorAt = (offset: number) => {
    const segments = Array.from(document.querySelectorAll<HTMLTextAreaElement>('[data-diary-segment]'))
    const target = segments.find(segment => Number(segment.dataset.start) <= offset && Number(segment.dataset.end) >= offset) ?? segments.at(-1)
    if (!target) return
    const start = Number(target.dataset.start)
    editorRef.current = target
    editorSegmentStartRef.current = start
    target.focus()
    const cursor = Math.max(0, Math.min(target.value.length, offset - start))
    target.setSelectionRange(cursor, cursor)
    cursorPositionRef.current = start + cursor
  }
  const editFromPreview = (event: MouseEvent<HTMLDivElement>, start: number, value: string) => {
    const preview = event.currentTarget
    const documentWithCaret = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
    const range = documentWithCaret.caretRangeFromPoint?.(event.clientX, event.clientY)
    if (range && preview.contains(range.startContainer)) {
      const prefix = document.createRange()
      prefix.selectNodeContents(preview)
      prefix.setEnd(range.startContainer, range.startOffset)
      cursorPositionRef.current = start + rawOffsetForFormattedText(value, prefix.toString().length)
    } else cursorPositionRef.current = start
    setEditingDiary(true)
    requestAnimationFrame(() => requestAnimationFrame(() => focusEditorAt(cursorPositionRef.current)))
  }
  const dictationStreamRef = useRef<MediaStream | null>(null)
  const dictationContextRef = useRef<AudioContext | null>(null)
  const dictationSourceRef = useRef<MediaStreamAudioSourceNode | null>(null)
  const dictationProcessorRef = useRef<AudioWorkletNode | ScriptProcessorNode | null>(null)
  const dictationMuteRef = useRef<GainNode | null>(null)
  const dictationFramesRef = useRef<AudioFrame[]>([])
  const dictationSamplesRef = useRef(0)
  const dictationSampleRateRef = useRef(16_000)
  const dictationTranscribedUntilRef = useRef(0)
  const dictationTranscriptRef = useRef('')
  const dictationInferenceRef = useRef(false)
  const dictationModelReadyRef = useRef(false)
  const dictationStopRequestedRef = useRef(false)
  const dictationTimerRef = useRef<number | null>(null)
  const dictationActiveRef = useRef(false)
  const lastDictationInsertionRef = useRef<{ entryId: string; start: number; text: string } | null>(null)
  const [dictating, setDictating] = useState(false)
  const [dictationMessage, setDictationMessage] = useState('')
  const [canUndoDictation, setCanUndoDictation] = useState(false)

  const persistEntry = (entry: DiaryEntry) => {
    const requestId = ++saveRequestRef.current
    setSaveState('saving')
    setSaveError('')
    void onSave(entry).then(saved => {
      if (requestId !== saveRequestRef.current) return
      const expectedBlocks = [...(entry.blocks ?? [])].sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0) || a.id.localeCompare(b.id)).map(({ id, kind, content, anchor }) => ({ id, kind, content, anchor: anchor ?? 0 }))
      const savedBlocks = [...(saved.blocks ?? [])].sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0) || a.id.localeCompare(b.id)).map(({ id, kind, content, anchor }) => ({ id, kind, content, anchor: anchor ?? 0 }))
      if (JSON.stringify(expectedBlocks) !== JSON.stringify(savedBlocks)) {
        setSaveState('error')
        setSaveError('The backend did not save the question block. Restart Nomi to load the latest diary changes.')
        return
      }
      selectedEntryRef.current = saved
      onSelect(saved)
      setSaveState('saved')
    }).catch(error => {
      if (requestId !== saveRequestRef.current) return
      setSaveState('error')
      setSaveError(error instanceof Error ? error.message : 'Check the backend connection and try again.')
    })
  }

  const commitDictationDraft = () => {
    const current = selectedEntryRef.current
    if (!current || current.id !== 'new' || (!current.title.trim() && !current.content.trim())) return
    const saved = { ...current, id: `d${Date.now()}` }
    selectedEntryRef.current = saved
    onSelect(saved)
    persistEntry(saved)
  }

  const pinQuestion = (question: string) => {
    const trimmed = question.trim()
    if (trimmed) setPinnedQuestions(current => current.includes(trimmed) ? current : [...current, trimmed])
  }

  const addQuestionToDiary = () => {
    const current = selectedEntryRef.current
    const question = inlinePrompt.trim()
    if (!current || !question) return
    const cursor = Math.max(0, Math.min(current.content.length, globalEditorSelection()))
    const lineEndIndex = current.content.indexOf('\n', cursor)
    const lineEnd = lineEndIndex < 0 ? current.content.length : lineEndIndex
    const followingText = current.content.slice(lineEnd)
    const content = `${current.content.slice(0, lineEnd)}\n${followingText || '\n'}`
    const anchor = lineEnd + 1
    const blocks: DiaryBlock[] = [...(current.blocks ?? [])].map(item => ({ ...item, anchor: (item.anchor ?? 0) >= anchor ? (item.anchor ?? 0) + 1 : (item.anchor ?? 0) }))
    const block: DiaryBlock = { id: crypto.randomUUID(), kind: 'dig_deeper_question', content: question, position: blocks.length, anchor }
    blocks.push(block)
    pendingBlockScrollRef.current = block.id
    setEditingDiary(true)
    updateEntry({ content, blocks: blocks.sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0)) })
  }

  const updateDiaryBlock = (id: string, content: string) => {
    const current = selectedEntryRef.current
    if (!current) return
    updateEntry({ blocks: (current.blocks ?? []).map(block => block.id === id ? { ...block, content } : block) })
  }

  const moveDiaryBlock = (id: string, offset: -1 | 1) => {
    const current = selectedEntryRef.current
    if (!current) return
    const blocks = [...(current.blocks ?? [])].sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0) || a.position - b.position)
    const index = blocks.findIndex(block => block.id === id)
    if (index < 0) return
    const block = blocks[index]
    const anchor = Math.max(0, Math.min(current.content.length, block.anchor ?? 0))
    let content = current.content
    let nextAnchor: number

    const adjacentBlock = blocks[index + offset]
    if (adjacentBlock && (adjacentBlock.anchor ?? 0) === anchor) {
      // When blocks share a line, move one block within that line.
      blocks[index] = adjacentBlock
      blocks[index + offset] = block
      updateEntry({ blocks: blocks.map((item, position) => ({ ...item, position })) })
      return
    }

    const lineStart = current.content.lastIndexOf('\n', anchor - 1) + 1
    if (offset < 0) {
      if (lineStart === 0) return
      nextAnchor = current.content.lastIndexOf('\n', lineStart - 2) + 1
    } else {
      const nextLineBreak = current.content.indexOf('\n', anchor)
      if (nextLineBreak >= 0) nextAnchor = nextLineBreak + 1
      else {
        content = `${current.content}\n`
        nextAnchor = content.length
      }
    }

    const moved = { ...block, anchor: nextAnchor }
    const reordered = blocks.map(item => item.id === id ? moved : item)
      .sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0) || (a.id === id ? offset : b.id === id ? -offset : a.position - b.position))
      .map((item, position) => ({ ...item, position }))
    updateEntry({ content, blocks: reordered })
  }

  const reorderDiaryBlock = (fromId: string, toId: string) => {
    const current = selectedEntryRef.current
    if (!current || fromId === toId) return
    const blocks = [...(current.blocks ?? [])].sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0))
    const from = blocks.findIndex(block => block.id === fromId)
    const to = blocks.findIndex(block => block.id === toId)
    if (from < 0 || to < 0) return
    const sourceAnchor = blocks[from].anchor ?? 0
    blocks[from] = { ...blocks[from], anchor: blocks[to].anchor ?? 0 }
    blocks[to] = { ...blocks[to], anchor: sourceAnchor }
    updateEntry({ blocks: blocks.map((item, position) => ({ ...item, position })).sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0)) })
  }

  const removeDiaryBlock = (id: string) => {
    const current = selectedEntryRef.current
    if (!current) return
    updateEntry({ blocks: (current.blocks ?? []).filter(block => block.id !== id).map((block, position) => ({ ...block, position })) })
  }

  const appendDictationText = (text: string) => {
    const current = selectedEntryRef.current
    let addition = sanitizeTranscribedText(text)
    if (!current || !addition) return
    const pinCommand = /\badd this (?:question|questions|qns|ques) to (?:the )?side\b/i
    const commandMatch = addition.match(pinCommand)
    if (commandMatch) {
      if (inlinePromptRef.current.trim()) {
        pinQuestion(inlinePromptRef.current)
        setDictationMessage('Added the Dig deeper question to the side.')
      } else {
        setDictationMessage('There is no Dig deeper question to add to the side yet.')
      }
      addition = sanitizeTranscribedText(addition.replace(pinCommand, ''))
    }
    if (!addition) return
    const separator = current.content && !/[\s\n]$/.test(current.content) ? ' ' : ''
    const insertion = `${separator}${addition}`
    const updated = { ...current, content: `${current.content}${insertion}` }
    if (updated.id === 'new') updated.id = `d${Date.now()}`
    lastDictationInsertionRef.current = { entryId: updated.id, start: current.content.length, text: insertion }
    setCanUndoDictation(true)
    feedbackRequestRef.current += 1
    setInlinePrompt('')
    selectedEntryRef.current = updated
    onSelect(updated)
    persistEntry(updated)
    requestAnimationFrame(() => {
      if (document.activeElement !== editorRef.current) return
      const cursor = updated.content.length
      focusEditorAt(cursor)
    })
  }

  const collectAudio = (start: number, end: number) => {
    const output = new Float32Array(end - start)
    for (const frame of dictationFramesRef.current) {
      const frameEnd = frame.start + frame.audio.length
      const copyStart = Math.max(start, frame.start)
      const copyEnd = Math.min(end, frameEnd)
      if (copyStart >= copyEnd) continue
      output.set(frame.audio.subarray(copyStart - frame.start, copyEnd - frame.start), copyStart - start)
    }
    return output
  }

  const releaseDictationAudio = () => {
    dictationProcessorRef.current?.disconnect()
    dictationSourceRef.current?.disconnect()
    dictationMuteRef.current?.disconnect()
    dictationStreamRef.current?.getTracks().forEach(track => track.stop())
    void dictationContextRef.current?.close()
    dictationProcessorRef.current = null
    dictationSourceRef.current = null
    dictationMuteRef.current = null
    dictationStreamRef.current = null
    dictationContextRef.current = null
  }

  const processAvailableAudio = async (final = false) => {
    if (!dictationModelReadyRef.current || dictationInferenceRef.current) return
    const sampleRate = dictationSampleRateRef.current
    const end = dictationSamplesRef.current
    const previousEnd = dictationTranscribedUntilRef.current
    if (end <= previousEnd) {
      if (final) {
        releaseDictationAudio()
        setDictationMessage(dictationTranscriptRef.current ? 'Dictation stopped.' : 'No speech captured.')
      }
      return
    }
    if (!final && end - previousEnd < sampleRate * 6) return

    const overlapSamples = sampleRate * 2
    const start = previousEnd ? Math.max(0, previousEnd - overlapSamples) : 0
    const audio = collectAudio(start, end)
    if (audio.length < sampleRate * 0.5) {
      if (final) {
        releaseDictationAudio()
        setDictationMessage(dictationTranscriptRef.current ? 'Dictation stopped.' : 'No speech captured.')
      }
      return
    }

    dictationInferenceRef.current = true
    setDictationMessage(final ? 'Transcribing the final words locally...' : 'Transcribing speech locally...')
    try {
      const transcript = sanitizeTranscribedText(await transcribePcm(audio, sampleRate, setDictationMessage))
      if (transcript) {
        const merged = mergeOverlappingTranscript(dictationTranscriptRef.current, transcript)
        const addition = sanitizeTranscribedText(merged.slice(dictationTranscriptRef.current.length).trim())
        dictationTranscriptRef.current = sanitizeTranscribedText(merged) || ''
        appendDictationText(addition)
      }
      dictationTranscribedUntilRef.current = end
      const keepFrom = Math.max(0, end - overlapSamples)
      dictationFramesRef.current = dictationFramesRef.current.filter(frame => frame.start + frame.audio.length > keepFrom)
    } catch (error) {
      dictationTranscribedUntilRef.current = end
      setDictationMessage(error instanceof Error ? `Local Whisper failed: ${error.message}` : 'Local Whisper could not transcribe this audio.')
    } finally {
      dictationInferenceRef.current = false
      if (dictationStopRequestedRef.current) {
        if (dictationSamplesRef.current > dictationTranscribedUntilRef.current) void processAvailableAudio(true)
        else {
          releaseDictationAudio()
          setDictationMessage(dictationTranscriptRef.current ? 'Dictation stopped.' : 'No speech captured.')
        }
      } else if (dictationActiveRef.current) {
        setDictationMessage('Listening. New words appear as Whisper recognizes them.')
      }
    }
  }

  const stopDictation = () => {
    dictationActiveRef.current = false
    dictationStopRequestedRef.current = true
    if (dictationTimerRef.current !== null) window.clearInterval(dictationTimerRef.current)
    dictationTimerRef.current = null
    setDictating(false)
    setDictationMessage('Finishing local transcription...')
    releaseDictationAudio()
    commitDictationDraft()
    void processAvailableAudio(true)
  }
  const startDictation = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setDictationMessage('Audio recording is not supported in this browser.')
      return
    }
    const current = selectedEntryRef.current
    if (!current) return
    if (!editorRef.current?.isConnected) {
      setEditingDiary(true)
      requestAnimationFrame(() => requestAnimationFrame(() => { void startDictation() }))
      return
    }
    setDictationMessage('Waiting for microphone access...')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (error) {
      setDictationMessage(error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'Allow microphone access in your browser to dictate.'
        : 'Could not access the microphone. Check your browser settings and try again.')
      return
    }

    dictationStreamRef.current = stream
    dictationFramesRef.current = []
    dictationSamplesRef.current = 0
    dictationTranscribedUntilRef.current = 0
    dictationTranscriptRef.current = ''
    dictationModelReadyRef.current = false
    dictationStopRequestedRef.current = false
    dictationInferenceRef.current = false

    let context: AudioContext
    try {
      context = new AudioContext()
      await context.resume()
    } catch {
      stream.getTracks().forEach(track => track.stop())
      dictationStreamRef.current = null
      setDictationMessage('Could not start audio processing in this browser.')
      return
    }
    dictationContextRef.current = context
    dictationSampleRateRef.current = context.sampleRate
    const source = context.createMediaStreamSource(stream)
    const mute = context.createGain()
    mute.gain.value = 0
    dictationSourceRef.current = source
    dictationMuteRef.current = mute

    const addAudio = (audio: Float32Array) => {
      if (!audio.length || dictationStopRequestedRef.current) return
      dictationFramesRef.current.push({ start: dictationSamplesRef.current, audio })
      dictationSamplesRef.current += audio.length
    }

    try {
      if (context.audioWorklet) {
        const workletCode = `class WhisperPcmCapture extends AudioWorkletProcessor { process(inputs, outputs) { const input = inputs[0]?.[0]; const output = outputs[0]?.[0]; if (input) { const copy = input.slice(); this.port.postMessage(copy, [copy.buffer]); } if (output) output.fill(0); return true; } } registerProcessor('whisper-pcm-capture', WhisperPcmCapture);`
        const workletUrl = URL.createObjectURL(new Blob([workletCode], { type: 'text/javascript' }))
        try {
          await context.audioWorklet.addModule(workletUrl)
        } finally {
          URL.revokeObjectURL(workletUrl)
        }
        const processor = new AudioWorkletNode(context, 'whisper-pcm-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 })
        processor.port.onmessage = event => addAudio(event.data as Float32Array)
        dictationProcessorRef.current = processor
        source.connect(processor)
        processor.connect(mute)
      } else {
        const processor = context.createScriptProcessor(4096, 1, 1)
        processor.onaudioprocess = event => {
          addAudio(event.inputBuffer.getChannelData(0).slice())
          event.outputBuffer.getChannelData(0).fill(0)
        }
        dictationProcessorRef.current = processor
        source.connect(processor)
        processor.connect(mute)
      }
      mute.connect(context.destination)
    } catch (error) {
      releaseDictationAudio()
      setDictationMessage(error instanceof Error ? `Could not initialize audio capture: ${error.message}` : 'Could not initialize audio capture.')
      return
    }

    dictationActiveRef.current = true
    setDictating(true)
    setDictationMessage('Loading Whisper Tiny locally. You can start speaking now.')
    dictationTimerRef.current = window.setInterval(() => { void processAvailableAudio(false) }, 1000)
    void preloadWhisper(setDictationMessage).then(() => {
      dictationModelReadyRef.current = true
      setDictationMessage(dictationStopRequestedRef.current ? 'Transcribing the final words locally...' : 'Whisper is ready. Listening locally.')
      void processAvailableAudio(dictationStopRequestedRef.current)
    }).catch(error => {
      dictationActiveRef.current = false
      setDictating(false)
      dictationStopRequestedRef.current = true
      if (dictationTimerRef.current !== null) window.clearInterval(dictationTimerRef.current)
      dictationTimerRef.current = null
      releaseDictationAudio()
      setDictationMessage(error instanceof Error ? `Could not load local Whisper: ${error.message}` : 'Could not load local Whisper.')
    })
  }
  useEffect(() => () => {
    dictationActiveRef.current = false
    dictationStopRequestedRef.current = true
    if (dictationTimerRef.current !== null) window.clearInterval(dictationTimerRef.current)
    releaseDictationAudio()
  }, [])
  useEffect(() => {
    if (!selected && dictationActiveRef.current) stopDictation()
  }, [selected])
  useEffect(() => {
    const firstEditor = editingDiary ? document.querySelector<HTMLTextAreaElement>('[data-diary-segment]') : null
    editorRef.current = firstEditor
    editorSegmentStartRef.current = Number(firstEditor?.dataset.start ?? 0)
  }, [selected?.id, editingDiary])
  useLayoutEffect(() => {
    if (!selected) return
    const writing = document.querySelector<HTMLElement>('.diary-notebook .notebook-writing')
    if (!writing) return

    const alignWritingLines = () => {
      const writingTop = writing.getBoundingClientRect().top
      const surfaces = writing.querySelectorAll<HTMLElement>('[data-diary-segment], .notebook-formatted-preview')
      for (const surface of surfaces) {
        const top = Math.round(surface.getBoundingClientRect().top - writingTop + writing.scrollTop)
        const leadingSpace = (48 - (top % 48)) % 48
        surface.style.setProperty('--notebook-leading-space', `${leadingSpace}px`)
        if (surface instanceof HTMLTextAreaElement) {
          surface.style.height = 'auto'
          const minHeight = (surface.classList.contains('notebook-text-segment') ? 48 : 420) + leadingSpace
          surface.style.height = `${Math.max(minHeight, surface.scrollHeight)}px`
        }
      }
    }

    alignWritingLines()
    const observer = new ResizeObserver(alignWritingLines)
    observer.observe(writing)
    window.addEventListener('resize', alignWritingLines)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', alignWritingLines)
    }
  }, [selected?.id, selected?.content, selected?.blocks, editingDiary])
  useEffect(() => {
    const previous = moodEntrySnapshotRef.current
    const current = selected ? { id: selected.id, title: selected.title, content: selected.content } : null
    const wasEnabled = autoMoodEnabledRef.current
    const enabledNow = autoGenerateMood && !wasEnabled
    moodEntrySnapshotRef.current = current
    autoMoodEnabledRef.current = autoGenerateMood
    if (!autoGenerateMood || !selected || !selected.content.trim()) {
      setMoodGenerationStatus('idle')
      return
    }
    const switchedToSavedDraft = previous?.id === 'new' && selected.id !== 'new'
    const sameEntry = previous?.id === selected.id || switchedToSavedDraft
    const changed = previous?.title !== selected.title || previous?.content !== selected.content
    if (!enabledNow && !sameEntry) {
      setMoodGenerationStatus('idle')
      return
    }
    if (!enabledNow && !changed) return

    const entry = { id: selected.id, title: selected.title, content: selected.content }
    let active = true
    setMoodGenerationStatus('waiting')
    const timer = window.setTimeout(() => {
      if (!active) return
      setMoodGenerationStatus('generating')
      void aiService.generateMoodVariables({ title: entry.title, content: entry.content }).then(generated => {
        const latest = selectedEntryRef.current
        if (!active || !autoGenerateMood || !latest || latest.id !== entry.id || latest.title !== entry.title || latest.content !== entry.content) return
        const updated = { ...latest, ...generated }
        selectedEntryRef.current = updated
        onSelect(updated)
        setMoodGenerationStatus('generated')
        persistEntry(updated)
      }).catch(() => {
        if (active) setMoodGenerationStatus('failed')
      })
    }, 1200)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [autoGenerateMood, selected?.id, selected?.title, selected?.content])
  useEffect(() => { cursorPositionRef.current = selected?.content.length ?? 0 }, [selected?.id])
  useEffect(() => {
    const pendingId = pendingBlockScrollRef.current
    if (!pendingId || !selected?.blocks?.some(block => block.id === pendingId)) return
    pendingBlockScrollRef.current = null
    const block = selected.blocks.find(item => item.id === pendingId)
    requestAnimationFrame(() => {
      document.getElementById(`diary-question-block-${pendingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      if (block) focusEditorAt((block.anchor ?? 0) + 1)
    })
  }, [selected?.blocks])
  useEffect(() => { setPinnedQuestions([]) }, [selected?.id])
  const createEntry = () => {
    saveRequestRef.current += 1
    setSaveState('saved')
    setSaveError('')
    feedbackRequestRef.current += 1
    setFeedback('')
    setFeedbackError('')
    setFeedbackAction(null)
    setFeedbackKind(null)
    const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date())
    setMediaUploadError('')
    onSelect({ id: 'new', date, title: '', content: '', mood: defaultMood, energy: defaultEnergy, topics: [], people: [], memoryIds: [], media: [] })
  }
  const updateEntry = (changes: Partial<DiaryEntry>) => {
    const current = selectedEntryRef.current
    if (!current) return
    feedbackRequestRef.current += 1
    setFeedback('')
    setFeedbackError('')
    setFeedbackAction(null)
    setFeedbackKind(null)
    setInlinePrompt('')
    const updated = { ...current, ...changes }
    if (updated.id === 'new' && (updated.title.trim() || updated.content.trim() || updated.media?.length || updated.blocks?.length)) updated.id = `d${Date.now()}`
    selectedEntryRef.current = updated
    onSelect(updated)
    if (updated.id !== 'new') persistEntry(updated)
  }
  const updateDiaryTextSegment = (start: number, end: number, value: string) => {
    const current = selectedEntryRef.current
    if (!current) return
    const blocks = shiftBlockAnchors(current.blocks ?? [], start, end, value.length)
    updateEntry({ content: `${current.content.slice(0, start)}${value}${current.content.slice(end)}`, blocks })
  }
  const addFormatting = (before: string, after = before) => {
    const editor = editorRef.current
    if (!editor || !selected) return
    const start = globalEditorSelection()
    const end = start + (editor.selectionEnd - editor.selectionStart)
    const value = selected.content
    const selectedText = value.slice(start, end)
    const insertion = `${before}${selectedText || 'text'}${after}`
    const content = `${value.slice(0, start)}${insertion}${value.slice(end)}`
    updateEntry({ content, blocks: shiftBlockAnchors(selected.blocks ?? [], start, end, insertion.length) })
    setEditingDiary(false)
  }

  const handleInlineDigDeeper = async () => {
    if (!selected) return

    const cursor = globalEditorSelection()
    const beforeCursor = selected.content.slice(0, cursor)
    const sentenceStart = beforeCursor.slice(0, -1).lastIndexOf('.') + 1
    const phrase = beforeCursor.slice(sentenceStart).trim()
    const requestId = ++feedbackRequestRef.current
    setFeedbackKind('dig_deeper')
    setFeedback('')
    setFeedbackError('')
    setInlinePrompt('')
    setFeedbackAction(null)

    if (!phrase.trim()) {
      setFeedbackError('Place the cursor in a sentence or highlight the text you want to explore.')
      return
    }

    setFeedbackAction('dig_deeper')
    try {
      const response = await aiService.getWritingFeedback('dig_deeper', { title: selected.title, content: phrase }, useMemoryForDigDeeper)
      if (requestId !== feedbackRequestRef.current || !inlineDigDeeper) return
      setInlinePrompt(response.trim())
    } catch (error) {
      if (requestId === feedbackRequestRef.current) {
        setFeedbackError(error instanceof Error ? error.message : 'AI reflection is unavailable right now.')
      }
    } finally {
      if (requestId === feedbackRequestRef.current) setFeedbackAction(null)
    }
  }

  const toggleInlineDigDeeper = () => {
    if (inlineDigDeeper) {
      feedbackRequestRef.current += 1
      setInlineDigDeeper(false)
      setInlinePrompt('')
      setFeedback('')
      setFeedbackError('')
      setFeedbackAction(null)
      setFeedbackKind(null)
      return
    }
    setInlineDigDeeper(true)
    setInlinePrompt('')
    setFeedback('')
    setFeedbackError('')
    setFeedbackAction(null)
    setFeedbackKind(null)
  }
  const undoLastDictation = () => {
    const insertion = lastDictationInsertionRef.current
    const current = selectedEntryRef.current
    if (!insertion || !current || current.id !== insertion.entryId) return
    const end = insertion.start + insertion.text.length
    if (current.content.slice(insertion.start, end) !== insertion.text) {
      setDictationMessage('The latest dictated text changed, so it could not be undone safely.')
      return
    }
    const updated = { ...current, content: `${current.content.slice(0, insertion.start)}${current.content.slice(end)}`, blocks: shiftBlockAnchors(current.blocks ?? [], insertion.start, end, 0) }
    lastDictationInsertionRef.current = null
    setCanUndoDictation(false)
    setDictationMessage('Last dictated text undone.')
    selectedEntryRef.current = updated
    onSelect(updated)
    persistEntry(updated)
    requestAnimationFrame(() => {
      if (document.activeElement !== editorRef.current) return
      focusEditorAt(insertion.start)
    })
  }
  const insertList = () => {
    const editor = editorRef.current
    if (!editor || !selected) return
    const start = globalEditorSelection()
    const content = `${selected.content.slice(0, start)}\n• ${selected.content.slice(start)}`
    updateEntry({ content, blocks: shiftBlockAnchors(selected.blocks ?? [], start, start, 3) })
    setEditingDiary(false)
  }
  const requestFeedback = async (action: 'dig_deeper' | 'get_perspective', context?: { before: string; after: string; cursor: number }) => {
    if (!selected?.content.trim()) {
      setFeedbackKind(action)
      setFeedbackAction(null)
      setFeedbackError('Write a little about this moment first.')
      setFeedback('')
      return
    }
    const requestId = ++feedbackRequestRef.current
    setFeedbackAction(action)
    setFeedbackKind(action)
    setFeedbackError('')
    setFeedback('')
    try {
      const content = context ? `${context.before}${context.after}`.trim() || selected.content : selected.content
      const response = await aiService.getWritingFeedback(action, { title: selected.title, content }, action === 'dig_deeper' && useMemoryForDigDeeper)
      if (feedbackRequestRef.current !== requestId) return
      if (context && response && action === 'dig_deeper') {
        const insertion = response.trim()
        const before = context.before || ''
        const after = context.after || ''
        const nextText = `${before}${insertion}${after}`
        const updated = { ...selected, content: nextText }
        selectedEntryRef.current = updated
        onSelect(updated)
        persistEntry(updated)
        return
      }
      setFeedback(response)
    } catch (error) {
      if (feedbackRequestRef.current === requestId) setFeedbackError(error instanceof Error ? error.message : 'AI feedback is unavailable right now. Check the backend connection and try again.')
    } finally {
      if (feedbackRequestRef.current === requestId) setFeedbackAction(null)
    }
  }

  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target
      if (!(target instanceof HTMLElement) || !target.closest('.notebook-writing textarea, .diary-question-block textarea')) return
      const isMac = navigator.platform.includes('Mac')
      const command = isMac ? event.metaKey : event.ctrlKey
      if (!command || event.altKey) return

      if (event.key === 'Enter') {
        event.preventDefault()
        if (event.shiftKey) void toggleInlineDigDeeper()
        else if (inlineDigDeeper) toggleInlineDigDeeper()
        else void requestFeedback('dig_deeper')
      } else if (event.key.toLowerCase() === 'p' && !event.shiftKey) {
        event.preventDefault()
        void requestFeedback('get_perspective')
      }
    }

    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [inlineDigDeeper, selected?.id, selected?.title, selected?.content, useMemoryForDigDeeper])

  const handleMediaUpload = async (files: FileList | null) => {
    if (!files?.length) return
    const current = selectedEntryRef.current
    if (!current) return
    const chosen = Array.from(files)
    if ((current.media?.length ?? 0) + chosen.length > 20) {
      setMediaUploadError('An entry can have up to 20 photos or videos.')
      return
    }
    setUploadingMedia(true)
    setMediaUploadError('')
    try {
      const uploaded = await Promise.all(chosen.map(file => memoryService.uploadDiaryMedia(file)))
      const latest = selectedEntryRef.current
      if (!latest || latest.id !== current.id) return
      updateEntry({ media: [...(latest.media ?? []), ...uploaded] })
    } catch (error) {
      setMediaUploadError(error instanceof Error ? error.message : 'Could not upload this photo or video.')
    } finally {
      setUploadingMedia(false)
    }
  }

  const removeMedia = (mediaId: string) => {
    if (!selected) return
    updateEntry({ media: (selected.media ?? []).filter(media => media.id !== mediaId) })
  }

  const handleDeleteEntry = async (event: MouseEvent<HTMLButtonElement>, entry: DiaryEntry) => {
    event.stopPropagation()
    if (!window.confirm(`Delete "${entryDisplayTitle(entry)}"?`)) return
    setDeletingId(entry.id)
    try {
      await onDelete(entry)
      onSelect(null)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not delete this entry.')
    } finally {
      setDeletingId(null)
    }
  }

  const filteredDiary = diary.filter(entry => `${entry.title} ${entry.content} ${entry.date}`.toLowerCase().includes(search.toLowerCase()))
  const createFromImageEntry = (content: string) => {
    const title = content.split('\n').map(line => line.trim()).find(Boolean)?.slice(0, 100) ?? 'From image'
    const date = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date())
    onSelect({ id: 'new', date, title, content, mood: defaultMood, energy: defaultEnergy, topics: [], people: [], memoryIds: [], media: [], blocks: [] })
    onFromImageClose()
    setEditingDiary(true)
  }
  if (showFromImage) return <FromImageFlow onBack={() => { onFromImageClose(); onSelect(null) }} onCreate={createFromImageEntry} handwritingOcrModel={handwritingOcrModel} />
  const diaryParts: ({ type: 'text'; start: number; end: number } | { type: 'block'; block: DiaryBlock })[] = []
  if (selected) {
    let start = 0
    for (const block of [...(selected.blocks ?? [])].sort((a, b) => (a.anchor ?? 0) - (b.anchor ?? 0) || a.position - b.position)) {
      const anchor = Math.max(start, Math.min(selected.content.length, block.anchor ?? 0))
      diaryParts.push({ type: 'text', start, end: anchor })
      diaryParts.push({ type: 'block', block })
      start = anchor
    }
    diaryParts.push({ type: 'text', start, end: selected.content.length })
  }

  const isMac = navigator.platform.includes('Mac')
  const shortcutDigDeeper = isMac ? '⌘Enter' : 'Ctrl+Enter'
  const shortcutInline = isMac ? '⌘⇧Enter' : 'Ctrl+Shift+Enter'
  const shortcutPerspective = isMac ? '⌘P' : 'Ctrl+P'

  if (selected) return <> <section className="page-content diary-notebook">
    <button className="back-link diary-back-link" onClick={() => { saveRequestRef.current += 1; if (dictationActiveRef.current) stopDictation(); onSelect(null) }}><ChevronLeft size={15} /> All diary entries</button>
    <div className="notebook-heading"><div className="eyebrow">{selected.date.toUpperCase()}</div><input aria-label="Entry title" value={selected.title} onChange={event => updateEntry({ title: event.target.value })} placeholder="A day taking shape" maxLength={100} /><span className="notebook-save-state">{selected.id === 'new' ? 'DRAFT' : saveState === 'saving' ? 'SAVING…' : saveState === 'error' ? 'NOT SAVED' : 'SAVED IN YOUR DIARY'}</span></div>
    {autoGenerateMood ? <div className="notebook-auto-generated" role="status"><Sparkles size={13} /><span>{moodGenerationStatus === 'waiting' ? 'Mood details will be generated when you pause writing.' : moodGenerationStatus === 'generating' ? 'Reading your entry to infer mood details…' : moodGenerationStatus === 'failed' ? 'Mood details could not be generated. Your entry is still saved.' : !selected.content.trim() ? 'Add some writing to generate mood details.' : `${moodGenerationStatus === 'generated' ? 'Auto-generated' : 'Mood details'}: ${selected.mood || defaultMood} · ${selected.energy || defaultEnergy} · ${selected.moodScore ?? '—'}/10`}</span></div> : <>
      <div className="notebook-entry-preferences">
        <div className="notebook-preference-field"><span>Feeling</span><NotebookPreferenceSelect id="notebook-mood" label="Feeling" value={selected.mood || defaultMood} options={moodOptions} onChange={mood => updateEntry({ mood })} /></div>
        <div className="notebook-preference-field"><span>Energy</span><NotebookPreferenceSelect id="notebook-energy" label="Energy" value={selected.energy || defaultEnergy} options={energyOptions} onChange={energy => updateEntry({ energy })} /></div>
      </div>
      <fieldset className="notebook-mood-score">
        <legend>How was your mood? <span>0–10 · optional</span></legend>
        <div role="group" aria-label="Mood score from 0 to 10">
          {Array.from({ length: 11 }, (_, score) => <button type="button" key={score} aria-pressed={selected.moodScore === score} aria-label={`Mood score ${score} out of 10`} onClick={() => updateEntry({ moodScore: score })}>{score}</button>)}
        </div>
        <small>{selected.moodScore == null ? 'Not rated' : `Recorded score: ${selected.moodScore} / 10`}</small>
        {selected.moodScore != null && <button type="button" className="notebook-mood-clear" onClick={() => updateEntry({ moodScore: null })}>Clear rating</button>}
      </fieldset>
    </>}
    <div className="notebook-writing" aria-label="Diary entry">
      {inlineDigDeeper && <div className="inline-mode-indicator" aria-live="polite"><Brain size={13} /><span>Inline Dig Deeper is on — press <kbd>.</kbd> at the end of a sentence to get a question.</span><button type="button" onClick={() => { setInlineDigDeeper(false); setInlinePrompt(''); setFeedbackError(''); setFeedbackAction(null); setFeedbackKind(null); feedbackRequestRef.current += 1 }} aria-label="Exit inline Dig Deeper"><X size={13} /></button></div>}
      {diaryParts.map((part, index) => part.type === 'text'
        ? editingDiary
          ? <textarea key={`text-${index}`} className={(selected.blocks?.length ?? 0) > 0 ? 'notebook-text-segment' : ''} data-diary-segment="true" data-start={part.start} data-end={part.end} rows={Math.max(1, selected.content.slice(part.start, part.end).split('\n').length)} ref={element => { if (element && !editorRef.current) { editorRef.current = element; editorSegmentStartRef.current = part.start } }} aria-label="Diary entry text" value={selected.content.slice(part.start, part.end)} onFocus={event => { editorRef.current = event.currentTarget; editorSegmentStartRef.current = part.start }} onBlur={event => { cursorPositionRef.current = part.start + event.currentTarget.selectionStart }} onSelect={event => { cursorPositionRef.current = part.start + event.currentTarget.selectionStart }} onChange={event => { cursorPositionRef.current = part.start + event.currentTarget.selectionStart; updateDiaryTextSegment(part.start, part.end, event.target.value) }} placeholder={selected.content.length === 0 && selected.blocks?.length === 0 ? 'Start writing your thoughts…' : ''} spellCheck={spellCheck} style={{ fontSize: `${editorTextSize}px`, lineHeight: '48px' }} onKeyUp={event => { if (inlineDigDeeper && event.key === '.' && event.currentTarget.selectionStart === event.currentTarget.selectionEnd) void handleInlineDigDeeper() }} />
          : <div key={`preview-${index}`} className="notebook-formatted-preview" data-start={part.start} onClick={event => editFromPreview(event, part.start, selected.content.slice(part.start, part.end))} role="textbox" aria-label="Diary entry text, click to edit" aria-readonly="true" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); cursorPositionRef.current = part.start; setEditingDiary(true); requestAnimationFrame(() => requestAnimationFrame(() => focusEditorAt(part.start))) } }}>{renderDiaryFormatting(selected.content.slice(part.start, part.end))}</div>
        : <article id={`diary-question-block-${part.block.id}`} className="diary-question-block" key={part.block.id} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); reorderDiaryBlock(event.dataTransfer.getData('text/plain'), part.block.id) }}><header draggable onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', part.block.id) }} aria-label="Drag to move question block"><span aria-label="Dig deeper question" title="Dig deeper question"><Brain size={15} /></span><div><button type="button" aria-label={`Move question block up`} onClick={() => moveDiaryBlock(part.block.id, -1)}>Move up</button><button type="button" aria-label={`Move question block down`} onClick={() => moveDiaryBlock(part.block.id, 1)}>Move down</button><button type="button" className="diary-question-remove" aria-label="Remove question block" onClick={() => removeDiaryBlock(part.block.id)}><X size={14} /></button></div></header><textarea aria-label="Edit Dig deeper question" value={part.block.content} onChange={event => updateDiaryBlock(part.block.id, event.target.value)} rows={Math.min(2, Math.max(1, part.block.content.split('\n').length))} /></article>)}
    </div>
    {saveError && <p className="diary-save-error" role="alert">Could not save this entry: {saveError}</p>}
    {dictationMessage && <span className="notebook-sr-status" role="status">{dictationMessage}</span>}
    {(selected.media?.length ?? 0) > 0 && <div className="diary-media-grid" aria-label="Entry attachments">{selected.media?.map(media => <figure className="diary-media-item" key={media.id}>
      {media.media_type === 'image' ? <img src={media.url} alt={media.filename} /> : <video src={media.url} controls preload="metadata" aria-label={media.filename} />}
      <figcaption><span>{media.filename}</span><button type="button" onClick={() => removeMedia(media.id)} aria-label={`Remove ${media.filename}`}><X size={14} /></button></figcaption>
    </figure>)}</div>}
    {uploadingMedia && <p className="diary-media-status" role="status">Uploading photo or video…</p>}
    {mediaUploadError && <p className="diary-save-error" role="alert">{mediaUploadError}</p>}

  </section>
      {(inlineDigDeeper && (inlinePrompt || feedbackError || feedbackAction === 'dig_deeper') || feedbackKind === 'dig_deeper' && !inlineDigDeeper && (feedback || feedbackError || feedbackAction) || feedbackKind !== 'dig_deeper' && (feedback || feedbackError || feedbackAction)) && createPortal(<div className="diary-ai-overlay-stack">
        {feedbackKind === 'dig_deeper' && !inlineDigDeeper && (feedback || feedbackError || feedbackAction) && <aside className="diary-ai-feedback dig-deeper-modal" aria-live="polite"><div className="diary-ai-feedback-heading"><span className="diary-ai-feedback-title"><Brain size={15} />{feedbackAction ? 'Dig deeper · thinking…' : 'Dig deeper question'}</span><button type="button" className="diary-ai-feedback-close" aria-label="Close Dig deeper question" onClick={() => { feedbackRequestRef.current += 1; setFeedback(''); setFeedbackError(''); setFeedbackAction(null); setFeedbackKind(null) }}><X size={15} /></button></div><span className="dig-deeper-badge">Normal mode · one question for this entry</span>{feedback && <p>{feedback}</p>}{feedbackError && <p className="diary-ai-feedback-error" role="alert">{feedbackError}</p>}</aside>}
        {feedbackKind !== 'dig_deeper' && (feedback || feedbackError || feedbackAction) && <aside className="diary-ai-feedback" aria-live="polite"><div className="diary-ai-feedback-heading"><span className="diary-ai-feedback-title"><ArtificialIntelligence size={15} />{feedbackAction ? 'Thinking about your entry…' : feedbackError ? 'A moment for reflection' : 'A different perspective'}</span><button type="button" className="diary-ai-feedback-close" aria-label="Close perspective" onClick={() => { feedbackRequestRef.current += 1; setFeedback(''); setFeedbackError(''); setFeedbackAction(null); setFeedbackKind(null) }}><X size={15} /></button></div>{feedback && <p>{feedback}</p>}{feedbackError && <p className="diary-ai-feedback-error" role="alert">{feedbackError}</p>}</aside>}
        {inlineDigDeeper && (inlinePrompt || feedbackError || feedbackAction === 'dig_deeper') && <div className="diary-inline-prompt" role="region" aria-label="Dig deeper response" aria-live="polite"><div className="diary-inline-prompt-head"><span className="diary-inline-prompt-title"><Brain size={14} />{feedbackAction === 'dig_deeper' ? 'Inline dig deeper · thinking…' : 'Inline dig deeper'}</span><span className="inline-badge">INLINE MODE</span><div className="diary-inline-prompt-actions"><button type="button" className="diary-add-to-chat" disabled={!inlinePrompt.trim()} onClick={addQuestionToDiary}>Add to chat</button><button type="button" disabled={!inlinePrompt.trim() || pinnedQuestions.includes(inlinePrompt)} onClick={() => pinQuestion(inlinePrompt)}>{pinnedQuestions.includes(inlinePrompt) ? 'Added to side' : 'Add to side'}</button><button type="button" onClick={() => { setInlineDigDeeper(false); setInlinePrompt(''); setFeedbackError(''); setFeedbackKind(null); feedbackRequestRef.current += 1 }}>Close</button></div></div>{inlinePrompt && <p>{inlinePrompt}</p>}{feedbackError && <p className="diary-ai-feedback-error" role="alert">{feedbackError}</p>}</div>}
      </div>, document.body)}
      {pinnedQuestions.length > 0 && createPortal(<aside className="diary-pinned-questions" aria-label="Questions to return to"><div className="diary-pinned-questions-heading"><Brain size={15} /><span>Questions to return to</span></div><ul>{pinnedQuestions.map((question, index) => <li key={`${index}-${question}`}><p>{question}</p><button type="button" aria-label={`Remove saved question ${index + 1}`} onClick={() => setPinnedQuestions(current => current.filter((_, itemIndex) => itemIndex !== index))}><X size={14} /></button></li>)}</ul></aside>, document.body)}

    {createPortal(<div className="notebook-toolbar" role="toolbar" aria-label="Diary writing tools">
      <div className="notebook-ai-actions" role="group" aria-label="AI reflection tools" onMouseDown={event => event.preventDefault()}><div className="notebook-ai-tooltip-wrapper" onMouseEnter={() => setShowShortcuts(true)} onMouseLeave={() => setShowShortcuts(false)} onFocus={() => setShowShortcuts(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setShowShortcuts(false) }}><button type="button" className={inlineDigDeeper ? 'is-active inline-mode' : ''} onClick={() => { void toggleInlineDigDeeper() }} title={inlineDigDeeper ? `Exit inline mode (${shortcutInline})` : `Inline Dig Deeper (${shortcutInline}) · normal Dig deeper (${shortcutDigDeeper})`} aria-pressed={inlineDigDeeper} aria-describedby={showShortcuts ? 'notebook-ai-shortcuts' : undefined}><Brain size={16} /><span>{inlineDigDeeper ? 'Inline mode' : 'Dig deeper'}</span>{inlineDigDeeper && <span className="inline-badge">INLINE</span>}</button>{showShortcuts && <div id="notebook-ai-shortcuts" className="notebook-ai-shortcuts-tooltip" role="tooltip"><div><kbd>{shortcutDigDeeper}</kbd><span>Dig deeper</span></div><div><kbd>{shortcutInline}</kbd><span>Inline Dig Deeper</span></div><div><kbd>{shortcutPerspective}</kbd><span>Get perspective</span></div></div>}</div><button type="button" onClick={() => requestFeedback('get_perspective')} disabled={feedbackAction !== null} title={`Get perspective (${shortcutPerspective})`}><Compass size={16} /><span>{feedbackAction === 'get_perspective' ? 'Thinking…' : 'Get perspective'}</span></button></div>
      <span className="notebook-tool-divider" aria-hidden="true" /><div className="notebook-tool-group" role="group" aria-label="Notebook editing tools" onMouseDown={event => event.preventDefault()}><button type="button" title="Underline" aria-label="Underline selection" onClick={() => addFormatting('<u>', '</u>')}><Underline size={17} /></button><button type="button" title="Bulleted list" aria-label="Insert bulleted list" onClick={insertList}><List size={18} /></button><button type="button" title="Code" aria-label="Wrap in code marks" onClick={() => addFormatting('`')}><Code2 size={17} /></button><button type="button" title="Undo latest voice transcription" aria-label="Undo latest voice transcription" disabled={!canUndoDictation || lastDictationInsertionRef.current?.entryId !== selected.id} onClick={undoLastDictation}><RotateCcw size={17} /></button></div>
      <span className="notebook-tool-spacer" /><label className={`notebook-attach${uploadingMedia ? ' is-uploading' : ''}`} title="Attach photos or videos" aria-label="Attach photos or videos"><Paperclip size={16} /><span>{uploadingMedia ? 'Uploading…' : 'Photo / video'}</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple disabled={uploadingMedia} onChange={event => { void handleMediaUpload(event.target.files); event.currentTarget.value = '' }} /></label><span className="notebook-tool-divider notebook-attach-divider" aria-hidden="true" /><button type="button" className={`notebook-mic ${dictating ? 'is-listening' : ''}`} title={dictating ? 'Stop live dictation' : 'Start live dictation'} aria-label={dictating ? 'Stop live dictation — microphone on' : 'Start live dictation — microphone off'} aria-pressed={dictating} onClick={() => dictating ? stopDictation() : startDictation()}>{dictating ? <Mic size={17} /> : <MicOff size={17} />}<span className="notebook-mic-label" aria-hidden="true">{dictating ? 'Listening' : 'Mic off'}</span></button>
    </div>, document.body)}
  </>

  return <section className="page-content diary-library">
    <PageHeading eyebrow="YOUR OWN WORDS, HELD GENTLY" title="Your diary" subtitle="A space for your thoughts, plans, and everything in between." />
    <div className="diary-library-header"><button className="diary-new-entry" onClick={createEntry}><Plus size={19} /><span>New entry</span><ChevronRight size={16} /></button><button className="diary-from-image" onClick={onFromImageOpen}>from image →</button></div>
    <label className="diary-search"><Search size={15} /><input aria-label="Search entries" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search entries" /><span>{filteredDiary.length} entries</span></label>
    {loadError && <p className="diary-load-error" role="alert">Could not load diary entries: {loadError}</p>}
    {filteredDiary.length ? <div className="diary-library-list">{filteredDiary.map((entry, index) => <div className="diary-library-row" key={entry.id} onClick={() => { saveRequestRef.current += 1; setSaveState('saved'); setSaveError(''); onSelect(entry) }}>
      <button type="button" className="diary-library-entry" aria-label={`Open ${entryDisplayTitle(entry)}`}>
        <span className="diary-library-icon"><Feather size={16} /></span><span className="diary-library-copy"><span className="diary-library-meta">{entry.date}{entry.mood ? ` · ${entry.mood}` : ''}</span><b>{entryDisplayTitle(entry)}</b><small>{entry.content.slice(0, 150)}{entry.content.length > 150 ? '…' : ''}</small></span>
        {(entry.media?.length ?? 0) > 0 && <span className="diary-library-media" aria-label={`${entry.media?.length} attachments`}>{entry.media?.[0].media_type === 'image' ? <img src={entry.media?.[0].url} alt="" /> : <span className="diary-library-video">VIDEO</span>}{(entry.media?.length ?? 0) > 1 && <small>+{(entry.media?.length ?? 0) - 1}</small>}</span>}
        <ChevronRight size={16} className="diary-library-arrow" />
      </button>
      <button type="button" className="diary-library-delete" aria-label={`Delete ${entryDisplayTitle(entry)}`} disabled={deletingId === entry.id} onClick={event => void handleDeleteEntry(event, entry)}>
        {deletingId === entry.id ? 'Deleting…' : 'Delete'}
      </button>
    </div>)}</div> : loadError ? null : <div className="diary-library-empty"><div className="note-mark">“</div><h3>{search ? 'No entries found.' : 'Your diary is waiting.'}</h3><p>{search ? 'Try a different search.' : 'Start with one small moment from today.'}</p></div>}
    <aside className="diary-library-note"><span>✳</span>These are your moments, in your own words.</aside>
  </section>
}
