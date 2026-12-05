import { useState } from 'react'
import { ArtificialIntelligence, AudioLines, Bookmark, ChevronDown, ChevronRight, Feather, LockKeyhole, MessageSquare, Add as Plus } from '../../components/icons'
import { WordReveal } from '../../components/WordReveal'
import { AiUnavailableNotice } from '../../components/AiUnavailableNotice'
import type { AskChat, AskMode, AskTurn } from '../../services/aiService'
import type { Source } from '../../types'

const modes: AskMode[] = ['Recall', 'Reflect', 'Plan', 'Search', 'Search raw', 'General']
const prompts = ['What was I working on last Tuesday?', 'Why was I frustrated this week?', 'How have my priorities changed?']
const internalReply = /\b(?:journal_stats|vector_search|search_entries|sql_query|read_entry|related_entries)\b|\btools?\s+(?:returned|encountered|failed|error|unavailable)\b|\b(?:MCP|backend|database|SQL query)\b/i

function userFacingAnswer(answer: string, sources: Source[]) {
  if (internalReply.test(answer)) {
    const notes = sources.filter(source => source.snippet?.trim()).slice(0, 3)
    if (!notes.length) return "I couldn’t find a clear match, but a related feeling, person, or event may be another useful way to explore this."
    return `I found a few related notes: ${notes.map(source => `“${source.snippet!.trim()}” (${source.date})`).join('; ')}. They may not give a complete answer, but they could point to something worth exploring. What stands out to you?`
  }
  return answer.replace(/\s*\[E\d+\]/g, '').trim()
}

type Props = {
  query: string
  setQuery: (value: string) => void
  onAsk: (value?: string) => void
  turns: AskTurn[]
  chats: AskChat[]
  selectedChatId: string | null
  chatsLoading: boolean
  chatError: string
  onSelectChat: (id: string) => void
  onNewChat: () => void
  asking: boolean
  aiReady: boolean
  aiSetupStatus: string
  aiSetupProgress: number | null
  aiSetupActive: boolean
  onOpenSettings: () => void
  mode: AskMode
  setMode: (value: AskMode) => void
  contextOpen: boolean
  setContextOpen: (value: boolean) => void
  onOpenSource: (source: Source) => void
}

export function AskPage({ query, setQuery, onAsk, turns, chats, selectedChatId, chatsLoading, chatError, onSelectChat, onNewChat, asking, aiReady, aiSetupStatus, aiSetupProgress, aiSetupActive, onOpenSettings, mode, setMode, contextOpen, setContextOpen, onOpenSource }: Props) {
  const [showAiNotice, setShowAiNotice] = useState(false)
  const askWhenReady = (value?: string) => {
    if (!aiReady && mode !== 'Search raw') {
      setShowAiNotice(true)
      return
    }
    onAsk(value)
  }

  return <section className="ask-page page-content">
    <div className="ask-heading"><div className="eyebrow">A QUESTION FOR YOUR PAST</div><h1>Ask about <em>your life.</em></h1><p>Your conversations are saved, so you can return to a question whenever you like.</p></div>
    {chatError && <p className="ask-chat-error" role="alert">{chatError}</p>}
    <div className="ask-chat-layout">
      <aside className="ask-chat-sidebar" aria-label="Ask AI conversations">
        <button className="ask-new-chat" onClick={onNewChat} disabled={asking || chatsLoading}><Plus size={16} /> New chat</button>
        <div className="ask-chat-list">
          {chats.map(chat => <button className={`ask-chat-item ${chat.id === selectedChatId ? 'is-active' : ''}`} onClick={() => onSelectChat(chat.id)} key={chat.id} disabled={asking || chatsLoading} aria-current={chat.id === selectedChatId ? 'page' : undefined}>
            <MessageSquare size={15} /><span><b>{chat.title}</b><small>{chat.last_message || 'New chat'}</small></span>
          </button>)}
          {!chats.length && !chatsLoading && <p className="ask-chat-list-empty">Your chats will appear here.</p>}
        </div>
      </aside>
      <div className="ask-chat-main">
        <div className="ask-modes" aria-label="Answer mode">{modes.map(item => <button className={mode === item ? 'selected' : ''} onClick={() => setMode(item)} key={item}>{item}</button>)}</div>
        {mode === 'Search raw' && <p className="ask-mode-hint">Shows direct journal matches without an assistant-written answer.</p>}
        <div className="ask-composer">
        <textarea value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); askWhenReady() } }} placeholder={mode === 'Search raw' ? 'Search your journal…' : 'Ask about your life...'} disabled={chatsLoading || !selectedChatId} />
          <div className="ask-composer-bottom"><span><LockKeyhole size={12} /> {mode === 'Search raw' ? 'Direct meaning and exact-word matches' : 'Answers draw from what you’ve saved'}</span><button onClick={() => askWhenReady()} disabled={asking || chatsLoading || !selectedChatId}>{asking ? 'Searching…' : mode === 'Search raw' ? <>Search journal <ChevronRight size={15} /></> : <>Ask Memory <ChevronRight size={15} /></>}</button></div>
        </div>
        {turns.length === 0 && !asking && !chatsLoading && <div className="suggestions"><div className="section-caption"><span>QUESTIONS TO GET YOU STARTED</span></div>{prompts.map(item => <button onClick={() => askWhenReady(item)} key={item}><span>{item}</span><ChevronRight size={15} /></button>)}</div>}
        {chatsLoading && <div className="ask-empty-state">Loading your conversation…</div>}
        <div className="ask-conversation" aria-live="polite">
          {turns.map((turn, originalIndex) => ({ turn, originalIndex })).reverse().map(({ turn, originalIndex }) => <article className="answer-block" key={`${turn.question}-${turn.mode}-${originalIndex}`}>
            <div className="answer-meta"><span className="answer-mark"><ArtificialIntelligence size={15} /></span><span>{turn.mode === 'Search raw' ? 'DIRECT JOURNAL SEARCH' : turn.mode === 'General' ? 'A THOUGHTFUL ANSWER' : 'MEMORY FOUND A THREAD'}</span><span className="answer-mode">{turn.mode}</span></div>
            <div className="ask-user-question" draggable onDragStart={event => event.currentTarget.classList.add('is-dragging')} onDragEnd={event => event.currentTarget.classList.remove('is-dragging')}><b>You asked</b><p>{turn.question}</p></div>
            {turn.error ? <div className="inline-error">I couldn’t reach your assistant just now. Your question is still here; try asking again.</div> : turn.answer ? <p className="answer-copy"><WordReveal text={userFacingAnswer(turn.answer, turn.sources)} /></p> : asking && turn === turns.at(-1) ? <div className="answer-loading"><span className="loading-orb"><ArtificialIntelligence size={20} /></span><p>{turn.mode === 'Search raw' ? 'Searching your journal…' : 'Looking back through your memories...'}</p></div> : null}
            {turn.answer && turn.sources.length > 0 && <div className="sources-block"><div className="section-caption"><span>{turn.mode === 'Search raw' ? 'JOURNAL MATCHES' : 'JOURNAL ENTRIES'}</span><span className="soft-note">{turn.mode === 'Search raw' ? `${turn.sources.length} matching ${turn.sources.length === 1 ? 'entry' : 'entries'}` : `${turn.sources.length} ${turn.sources.length === 1 ? 'entry' : 'entries'} referenced`}</span></div><div className="source-cards">{turn.sources.map(source => <button type="button" onClick={() => onOpenSource(source)} key={`${source.id}${source.kind}`} title={`Open diary entry: ${source.title || source.date}`}><span className="source-type-icon"><Feather size={15} /></span><span><b>{source.title || 'Journal entry'}</b><small>{source.date}{source.matchMethod ? ` · ${source.matchMethod}` : ''}</small>{source.snippet && <em>{source.snippet}</em>}</span><span className="source-open-label">Open <ChevronRight size={13} /></span></button>)}</div></div>}
            {turn.answer && turn.mode !== 'Search raw' && <><button className="context-toggle" onClick={() => setContextOpen(!contextOpen)}>{contextOpen ? 'Hide retrieval context' : 'View retrieval context'} <ChevronDown size={14} /></button>{contextOpen && <div className="context-flow"><div><b>Your question</b><small>{turn.question}</small></div><i>↓</i><div><b>{turn.mode === 'Search' ? 'Matching journal entries' : 'Relevant memories'}</b><small>Sources and conversation context shaped this answer</small></div><i>↓</i><div><b>Personal memory assistant</b><small>Answer shaped in {turn.mode.toLowerCase()} mode</small></div></div>}</>}
          </article>)}
        </div>
      </div>
    </div>
    {showAiNotice && <AiUnavailableNotice progressMessage={aiSetupStatus || undefined} progressPercent={aiSetupProgress} progressActive={aiSetupActive} onClose={() => setShowAiNotice(false)} onOpenSettings={() => { setShowAiNotice(false); onOpenSettings() }} />}
  </section>
}
