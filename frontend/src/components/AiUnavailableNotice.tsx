import { ModelProgressBar } from './ModelProgressBar'

export function AiUnavailableNotice({ onClose, onOpenSettings, progressMessage, progressPercent, progressActive = false, title = 'For this, local AI has to be downloaded', copy = 'Your journal still works. Set up Ollama and its models in Settings when you’re ready.', label = 'LOCAL AI' }: { onClose: () => void; onOpenSettings: () => void; progressMessage?: string; progressPercent?: number | null; progressActive?: boolean; title?: string; copy?: string; label?: string }) {
  return <div className="ai-unavailable-overlay" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="ai-unavailable-dialog" role="alertdialog" aria-modal="true" aria-labelledby="ai-unavailable-title" aria-describedby="ai-unavailable-copy">
      <span className="ai-setup-kicker">{label}</span>
      <h2 id="ai-unavailable-title">{title}</h2>
      <p id="ai-unavailable-copy">{copy}</p>
      <div className="ai-unavailable-progress"><p>{progressMessage ?? (progressActive ? 'Preparing local AI models…' : 'Setup has not started. Open Settings to download the required models.')}</p><ModelProgressBar label="Local AI model setup progress" value={progressActive ? progressPercent ?? null : 0} /></div>
      <div className="ai-setup-actions">
        <button type="button" className="ai-setup-secondary" onClick={onClose}>Later</button>
        <button type="button" onClick={onOpenSettings}>Go to Settings</button>
      </div>
    </section>
  </div>
}
