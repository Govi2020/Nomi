import { useCallback, useEffect, useState } from 'react'
import { openOllamaDownload } from '../services/apiClient'
import { preloadKokoro } from '../services/kokoroTtsService'
import { downloadMissingAiModels, getLocalAiStatus, type LocalAiStatus } from '../services/localAiService'
import { talkTranscriptionService } from '../services/talkTranscriptionService'
import { trOCRService } from '../services/trOCRService'
import { ModelProgressBar, progressValueFrom } from './ModelProgressBar'
import { Cancel } from './icons'
import { isTauri } from '@tauri-apps/api/core'

export type OnboardingStep = 'welcome' | 'ollama' | 'voice' | 'trocr'

export function OnboardingScreen({ onFinish, onClose, voiceSetupStatus, voiceSetupProgress, onAiReadyChange, initialStep = 'welcome' }: { onFinish: () => void; onClose?: () => void; voiceSetupStatus?: string; voiceSetupProgress?: number | null; onAiReadyChange?: (ready: boolean) => void; initialStep?: OnboardingStep }) {
  const [step, setStep] = useState<OnboardingStep>(initialStep)
  const [aiStatus, setAiStatus] = useState<LocalAiStatus | null>(null)
  const [checkingAi, setCheckingAi] = useState(false)
  const [downloadingAi, setDownloadingAi] = useState(false)
  const [aiProgress, setAiProgress] = useState('')
  const [downloading, setDownloading] = useState<'whisper' | 'parakeet' | 'nemotron' | 'kokoro' | 'trocr' | null>(null)
  const [voiceProgress, setVoiceProgress] = useState('')
  const [error, setError] = useState('')

  const checkAi = useCallback(async () => {
    setCheckingAi(true)
    setError('')
    try {
      const status = await getLocalAiStatus()
      setAiStatus(status)
      onAiReadyChange?.(status.ready)
    } catch {
      setAiStatus(null)
      onAiReadyChange?.(false)
      setError('Local AI is unavailable right now. Your journal will still work.')
    } finally {
      setCheckingAi(false)
    }
  }, [onAiReadyChange])

  useEffect(() => { if (step === 'ollama') void checkAi() }, [checkAi, step])

  const downloadAiModels = async () => {
    if (!aiStatus?.ollama_reachable || downloadingAi) return
    setDownloadingAi(true)
    setError('')
    setAiProgress('Preparing required AI models…')
    try {
      await downloadMissingAiModels(aiStatus, setAiProgress)
      const nextStatus = await getLocalAiStatus()
      setAiStatus(nextStatus)
      setAiProgress(nextStatus.ready ? 'Ollama and both required models are ready.' : 'Model check finished; one or more models are still missing.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not download the AI models.')
    } finally {
      setDownloadingAi(false)
    }
  }

  const downloadVoiceModel = async (model: 'whisper' | 'parakeet' | 'nemotron' | 'kokoro' | 'trocr') => {
    setDownloading(model)
    setError('')
    const modelName = model === 'parakeet' ? 'Parakeet' : model === 'nemotron' ? 'Nemotron' : model === 'whisper' ? 'Whisper' : model === 'trocr' ? 'TrOCR handwriting' : 'Kokoro'
    setVoiceProgress(`Preparing ${modelName}…`)
    try {
      if (model === 'whisper' || model === 'parakeet' || model === 'nemotron') {
        await talkTranscriptionService.prepare(setVoiceProgress, model === 'parakeet' ? 'parakeet-ctc' : model)
      } else if (model === 'trocr') await trOCRService.prepare(setVoiceProgress)
      else await preloadKokoro(setVoiceProgress)
      setVoiceProgress(`${modelName} is ready on this device.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not download ${model}.`)
    } finally {
      setDownloading(null)
    }
  }

  return <div className="ai-onboarding-overlay">
    <section className="ai-onboarding-dialog" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" aria-describedby="onboarding-copy">
      {onClose && <button className="ai-onboarding-close" type="button" aria-label="Close setup" onClick={onClose}><Cancel size={17} /></button>}
      <div className="ai-onboarding-step">{step === 'welcome' ? 'WELCOME' : step === 'ollama' ? 'OPTIONAL · LOCAL AI' : step === 'trocr' ? 'OPTIONAL · HANDWRITING' : 'OPTIONAL · VOICE'}</div>
      {voiceSetupStatus && <div className="ai-onboarding-progress" role="status"><p>{voiceSetupStatus}</p><ModelProgressBar label="Voice model setup progress" value={voiceSetupStatus.includes('needs attention') ? 0 : voiceSetupProgress ?? null} /></div>}
      {step === 'welcome' && <>
        <h1 id="onboarding-title">A private place to remember</h1>
        <p id="onboarding-copy">Nomi works for journaling without AI. You can set up local AI and voice tools now, or skip and decide later in Settings.</p>
        <div className="ai-onboarding-actions">
          <button type="button" onClick={() => setStep('ollama')}>Set up my options</button>
          <button type="button" className="ai-setup-secondary" onClick={onFinish}>Skip for now</button>
        </div>
      </>}
      {step === 'ollama' && <>
        <h1 id="onboarding-title">Set up local AI</h1>
        <p id="onboarding-copy">Nomi checks for Ollama and starts it when installed. It also checks the chat and search models needed by AI features.</p>
        <p className="ai-onboarding-status" role="status">{checkingAi && !aiStatus ? 'Checking for Ollama and its models…' : aiStatus?.ready ? `Ready: ${aiStatus.chat_model} and ${aiStatus.embedding_model} are installed.` : aiStatus && !aiStatus.ollama_installed ? 'Ollama is not installed. Install it to use chat and reflection.' : aiStatus && !aiStatus.ollama_reachable ? aiStatus.ollama_starting ? 'Ollama is installed. Nomi is starting it…' : 'Ollama is installed, but could not start. Open Ollama or check again.' : aiStatus ? `Ollama is running. Missing models: ${[aiStatus.chat_model_installed ? null : aiStatus.chat_model, aiStatus.embedding_model_installed ? null : aiStatus.embedding_model].filter(Boolean).join(', ') || 'none'}.` : 'Local AI status could not be checked.'}</p>
        <div className="ai-onboarding-actions">
          {aiStatus && !aiStatus.ollama_installed && <button type="button" onClick={() => void openOllamaDownload().catch(reason => setError(String(reason)))}>Install Ollama</button>}
          {aiStatus?.ollama_reachable && !aiStatus.ready && <button type="button" disabled={downloadingAi} onClick={() => void downloadAiModels()}>{downloadingAi ? 'Downloading…' : 'Download required AI models'}</button>}
          <button type="button" className="ai-setup-secondary" disabled={checkingAi} onClick={() => void checkAi()}>{checkingAi ? 'Checking…' : 'Check again'}</button>
        </div>
        {aiProgress && <div className="ai-onboarding-progress" role="status"><p>{aiProgress}</p><ModelProgressBar label="Local AI model download progress" value={progressValueFrom(aiProgress)} /></div>}
        {error && <p className="ai-setup-error" role="alert">{error}</p>}
        <div className="ai-onboarding-footer">
          <button type="button" className="ai-onboarding-back" disabled={downloadingAi} onClick={() => setStep('welcome')}>Back</button>
          <button type="button" className="ai-onboarding-text-button" disabled={downloadingAi} onClick={() => setStep('voice')}>Continue to voice options</button>
          <button type="button" className="ai-onboarding-text-button" disabled={downloadingAi} onClick={onFinish}>Skip setup</button>
        </div>
      </>}
      {step === 'voice' && <>
        <h1 id="onboarding-title">Add voice tools</h1>
        <p id="onboarding-copy">Nomi starts preparing your selected speech model and, when voice replies are on, Kokoro as the app opens. First downloads can take a while. Whisper and Nemotron are available as alternatives.</p>
        <div className="ai-onboarding-downloads">
          <div><span><b>Parakeet</b><small>Default Talk speech model. Larger first download.</small></span><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('parakeet')}>{downloading === 'parakeet' ? 'Downloading…' : 'Download'}</button></div>
          <div><span><b>Whisper</b><small>An alternative speech model for Talk and diary dictation.</small></span><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('whisper')}>{downloading === 'whisper' ? 'Downloading…' : 'Download'}</button></div>
          {isTauri() && /Windows/i.test(navigator.userAgent) && <div><span><b>Nemotron</b><small>Optional Windows desktop speech model. May take several minutes to set up.</small></span><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('nemotron')}>{downloading === 'nemotron' ? 'Preparing…' : 'Set up'}</button></div>}
          <div><span><b>Kokoro</b><small>Reads AI replies aloud on this device.</small></span><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('kokoro')}>{downloading === 'kokoro' ? 'Downloading…' : 'Download'}</button></div>
          <div><span><b>TrOCR Handwriting</b><small>Read handwritten notes from images. A large download, saved on this device.</small></span><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('trocr')}>{downloading === 'trocr' ? 'Downloading…' : 'Download'}</button></div>
        </div>
        {voiceProgress && <div className="ai-onboarding-progress" role="status"><p>{voiceProgress}</p><ModelProgressBar label="Voice model download progress" value={progressValueFrom(voiceProgress)} /></div>}
        {error && <p className="ai-setup-error" role="alert">{error}</p>}
        <div className="ai-onboarding-footer">
          <button type="button" className="ai-onboarding-back" disabled={downloading !== null} onClick={() => setStep('ollama')}>Back</button>
          <button type="button" className="ai-onboarding-text-button" disabled={downloading !== null} onClick={onFinish}>Finish</button>
          <button type="button" className="ai-onboarding-text-button" disabled={downloading !== null} onClick={onFinish}>Skip setup</button>
        </div>
      </>}
      {step === 'trocr' && <>
        <h1 id="onboarding-title">Read handwritten notes</h1>
        <p id="onboarding-copy">Download the handwriting model to create diary entries from photos. It runs on this device and is kept for future sessions.</p>
        <div className="ai-onboarding-actions"><button type="button" className="ai-setup-secondary" disabled={downloading !== null} onClick={() => void downloadVoiceModel('trocr')}>{downloading === 'trocr' ? 'Downloading…' : 'Download handwriting model'}</button></div>
        {voiceProgress && <div className="ai-onboarding-progress" role="status"><p>{voiceProgress}</p><ModelProgressBar label="Handwriting model download progress" value={progressValueFrom(voiceProgress)} /></div>}
        {error && <p className="ai-setup-error" role="alert">{error}</p>}
        <div className="ai-onboarding-footer"><button type="button" className="ai-onboarding-back" disabled={downloading !== null} onClick={() => setStep('voice')}>Back</button><button type="button" className="ai-onboarding-text-button" disabled={downloading !== null} onClick={onFinish}>Finish</button></div>
      </>}
    </section>
  </div>
}
