import { apiClient } from './apiClient'

export type LocalAiStatus = {
  ollama_installed: boolean
  ollama_reachable: boolean
  ollama_starting: boolean
  chat_model: string
  chat_model_installed: boolean
  embedding_model: string
  embedding_model_installed: boolean
  ready: boolean
}

type ModelProgress = { status?: string; completed?: number; total?: number; error?: string }
export type ProgressHandler = (message: string) => void

export async function getLocalAiStatus() {
  return apiClient.get<LocalAiStatus>('/api/ai/status')
}

async function pullModel(model: 'chat' | 'embedding', name: string, onProgress: ProgressHandler) {
  const response = await apiClient.request('/api/ai/models/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model }),
  })
  if (!response.ok) throw new Error((await response.text()) || `Could not download ${name}.`)
  if (!response.body) throw new Error('The model download did not provide progress.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const handleLine = (line: string) => {
    if (!line.trim()) return
    const item = JSON.parse(line) as ModelProgress
    if (item.error) throw new Error(item.error)
    if (item.status) {
      const percent = item.total && item.completed !== undefined ? ` (${Math.floor(item.completed * 100 / item.total)}%)` : ''
      onProgress(`${name}: ${item.status}${percent}`)
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) handleLine(line)
    if (done) {
      handleLine(buffer)
      break
    }
  }
}

export async function downloadMissingAiModels(status: LocalAiStatus, onProgress: ProgressHandler) {
  if (!status.ollama_reachable) throw new Error('Ollama is not running yet. Check again in a moment.')
  if (!status.chat_model_installed) await pullModel('chat', status.chat_model, onProgress)
  if (!status.embedding_model_installed) await pullModel('embedding', status.embedding_model, onProgress)
}
