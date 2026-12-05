import { invoke, isTauri } from '@tauri-apps/api/core'
import { preloadWhisper, resamplePcm, transcribePcm } from './localTranscriptionService'
import { preloadParakeet, transcribeParakeet } from './parakeetTranscriptionService'

export type SpeechToTextModel = 'whisper' | 'parakeet-ctc' | 'nemotron'
type ProgressHandler = (message: string) => void

const modelName = (model: SpeechToTextModel) => model === 'parakeet-ctc' ? 'Parakeet' : model === 'nemotron' ? 'Nemotron' : 'Whisper'
let nemotronUnavailable = false
let parakeetUnavailable = false

async function prepareNemotron(onProgress: ProgressHandler) {
  if (!isTauri()) throw new Error('Nemotron is available in the Nomi desktop app.')
  onProgress('Setting up Nemotron speech recognition. This may take a few minutes the first time…')
  return invoke<string>('ensure_nemotron_speech')
}

async function transcribeNemotron(audio: Float32Array, sampleRate: number, onProgress: ProgressHandler) {
  const baseUrl = await prepareNemotron(onProgress)
  const pcm = await resamplePcm(audio, sampleRate)
  onProgress('Recognizing your words with Nemotron…')
  const socketUrl = baseUrl.replace(/^http/, 'ws') + '/v1/audio/transcriptions/realtime'
  return new Promise<string>((resolve, reject) => {
    const socket = new WebSocket(socketUrl)
    const timeout = window.setTimeout(() => { socket.close(); reject(new Error('Nemotron is taking longer than expected. Try again.')) }, 60_000)
    let sent = false
    const finish = (error?: Error, transcript = '') => {
      window.clearTimeout(timeout)
      socket.close()
      if (error) reject(error)
      else resolve(transcript.trim())
    }
    socket.onerror = () => finish(new Error('Could not connect to local Nemotron speech recognition.'))
    socket.onmessage = event => {
      let message: { type?: string; text?: string; transcript?: string; delta?: string; message?: string }
      try { message = JSON.parse(String(event.data)) as typeof message } catch { return }
      if (message.type === 'session.created') {
        socket.send(JSON.stringify({ type: 'session.update', session: { sample_rate: 16000, automatic_punctuation: true, language: 'en' } }))
      } else if (message.type === 'session.updated' && !sent) {
        const pcm16 = new ArrayBuffer(pcm.length * 2)
        const view = new DataView(pcm16)
        for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, Math.max(-1, Math.min(1, pcm[i])) * (pcm[i] < 0 ? 32768 : 32767), true)
        socket.send(pcm16)
        socket.send(JSON.stringify({ type: 'input_audio_buffer.commit' }))
        sent = true
      } else if (message.type === 'conversation.item.input_audio_transcription.completed') {
        finish(undefined, message.transcript ?? message.text ?? '')
      } else if (message.type === 'error') {
        finish(new Error(message.message ?? 'Nemotron could not transcribe this recording.'))
      }
    }
  })
}

export const talkTranscriptionService = {
  prepare(onProgress: ProgressHandler, model: SpeechToTextModel = 'parakeet-ctc') {
    onProgress(`Preparing local ${modelName(model)} speech recognition…`)
    if (model === 'parakeet-ctc') {
      parakeetUnavailable = false
      return preloadParakeet(onProgress).catch(error => {
        parakeetUnavailable = true
        onProgress('Parakeet is unavailable. Preparing local Whisper as a backup…')
        return preloadWhisper(onProgress).catch(() => { throw error })
      })
    }
    if (model === 'nemotron') {
      nemotronUnavailable = false
      return prepareNemotron(onProgress).then(() => undefined).catch(error => {
        nemotronUnavailable = true
        onProgress('Nemotron is unavailable. Preparing local Whisper as a backup…')
        return preloadWhisper(onProgress).catch(() => { throw error })
      })
    }
    if (model === 'whisper') return preloadWhisper(onProgress)
    return preloadParakeet(onProgress)
  },

  async transcribe(audio: Float32Array, sampleRate: number, onProgress: ProgressHandler, model: SpeechToTextModel = 'parakeet-ctc') {
    if (model === 'nemotron') {
      if (nemotronUnavailable) return transcribePcm(audio, sampleRate, onProgress)
      try {
        return await transcribeNemotron(audio, sampleRate, onProgress)
      } catch (error) {
        nemotronUnavailable = true
        onProgress('Nemotron is unavailable. Using local Whisper for this recording…')
        return transcribePcm(audio, sampleRate, onProgress).catch(() => { throw error })
      }
    }
    if (model === 'parakeet-ctc' && parakeetUnavailable) return transcribePcm(audio, sampleRate, onProgress)
    onProgress(`Recognizing your words with ${modelName(model)}…`)
    if (model === 'whisper') return transcribePcm(audio, sampleRate, onProgress)
    try {
      return await transcribeParakeet(audio, sampleRate, onProgress)
    } catch (error) {
      parakeetUnavailable = true
      onProgress('Parakeet is unavailable. Using local Whisper for this recording…')
      return transcribePcm(audio, sampleRate, onProgress).catch(() => { throw error })
    }
  },
}
