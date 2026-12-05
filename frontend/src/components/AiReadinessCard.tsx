import { useCallback, useEffect, useState } from 'react'
import { openOllamaDownload } from '../services/apiClient'
import { downloadMissingAiModels, getLocalAiStatus, type LocalAiStatus } from '../services/localAiService'
import { ModelProgressBar, progressValueFrom } from './ModelProgressBar'

export function AiReadinessCard({ gentle = false, onStatusChange, onOpenSettings, onSetupProgress }: { gentle?: boolean; onStatusChange?: (ready: boolean) => void; onOpenSettings?: () => void; onSetupProgress?: (message: string, percent: number | null, active: boolean) => void }) {
  const [status, setStatus] = useState<LocalAiStatus | null>(null)
  const [checking, setChecking] = useState(true)
  const [pulling, setPulling] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    setChecking(true)
    setError('')
    try {
      const nextStatus = await getLocalAiStatus()
      setStatus(nextStatus)
      onStatusChange?.(nextStatus.ready)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not check the local AI service.')
      onStatusChange?.(false)
    }
    finally { setChecking(false) }
  }, [onStatusChange])

  useEffect(() => { void refresh() }, [refresh])

  const missingModelNames = [
    status?.chat_model_installed ? null : status?.chat_model,
    status?.embedding_model_installed ? null : status?.embedding_model,
  ].filter((name): name is string => Boolean(name))

  if (gentle) {
    const message = checking && !status
      ? 'Checking AI status…'
      : status?.ready
        ? 'AI active'
        : status?.ollama_starting
          ? 'AI starting…'
          : 'AI inactive'
    return <section className={`ai-setup-gentle ${status?.ready ? 'is-ready' : ''}`} aria-live="polite">
      <span className="ai-setup-kicker">LOCAL AI</span>
      <p>{message}</p>
    </section>
  }

  const installModels = async () => {
    if (!status || !status.ollama_reachable || pulling) return
    setPulling(true)
    setError('')
    try {
      onSetupProgress?.('Preparing local AI models…', null, true)
      await downloadMissingAiModels(status, message => {
        setProgress(message)
        onSetupProgress?.(message, progressValueFrom(message), true)
      })
      await refresh()
      setProgress('')
      onSetupProgress?.('', 100, false)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Model download failed.'
      setError(message)
      onSetupProgress?.(`Local AI setup failed: ${message}`, null, false)
    } finally {
      setPulling(false)
    }
  }

  if (!checking && !error && status?.ready) return <section className="ai-setup-card ai-setup-ready" aria-live="polite">
    <div className="ai-setup-copy"><span className="ai-setup-kicker">LOCAL AI READY</span><p>{status.chat_model} and {status.embedding_model} are available on this device.</p></div>
    <div className="ai-setup-actions"><button type="button" className="ai-setup-secondary" onClick={() => void refresh()}>Check again</button></div>
  </section>
  if (checking && !status) return <section className="ai-setup-card" aria-live="polite"><span className="ai-setup-kicker">LOCAL AI</span><p>Checking Ollama availability…</p></section>

  const ollamaMissing = Boolean(status && !status.ollama_installed)
  const ollamaFailedToStart = Boolean(status?.ollama_installed && !status.ollama_reachable && !status.ollama_starting)
  const missingModels = Boolean(status?.ollama_reachable && (!status.chat_model_installed || !status.embedding_model_installed))
  return <section className="ai-setup-card" aria-live="polite">
    <div className="ai-setup-copy">
      <span className="ai-setup-kicker">LOCAL AI</span>
      <h2>{ollamaMissing ? 'Install Ollama for local AI' : status?.ollama_starting ? 'Starting Ollama…' : ollamaFailedToStart ? 'Ollama could not start' : missingModels ? 'Download the missing AI models' : 'Could not check AI readiness'}</h2>
      <p>{ollamaMissing
        ? 'Ollama was not found on this computer. Install it to enable local AI; journaling still works without it.'
        : status?.ollama_starting
          ? 'Ollama is installed and Nomi is starting it. Check again in a moment.'
          : ollamaFailedToStart
            ? 'Ollama is installed, but Nomi could not start its local service. Retry the check or open Ollama from the Start menu.'
        : missingModels
          ? `Missing: ${missingModelNames.join(', ')}. Nomi uses ${status?.chat_model} for chat and ${status?.embedding_model} for search. Downloads stay on your device.`
          : error || 'The local AI service could not be checked.'}</p>
      {progress && <div className="ai-setup-progress-wrap"><p className="ai-setup-progress" role="status">{progress}</p><ModelProgressBar label="Local AI model download progress" value={progressValueFrom(progress)} /></div>}
      {error && !ollamaMissing && <p className="ai-setup-error" role="alert">{error}</p>}
    </div>
    <div className="ai-setup-actions">
      {ollamaMissing && <button type="button" className="ai-setup-secondary" onClick={() => void openOllamaDownload().catch(reason => setError(String(reason)))}>Install Ollama</button>}
      {missingModels && <button type="button" disabled={pulling} onClick={() => void installModels()}>{pulling ? 'Downloading…' : 'Download required models'}</button>}
      <button type="button" className="ai-setup-secondary" disabled={checking || pulling} onClick={() => void refresh()}>{checking ? 'Checking…' : 'Check again'}</button>
    </div>
  </section>
}
