export const moodOptions = ['Thoughtful', 'Happy', 'Calm', 'Grateful', 'Frustrated', 'Anxious', 'Sad', 'Hopeful']
export const energyOptions = ['Low', 'Steady', 'High']

export interface UserPreferences {
  defaultMood: string
  defaultEnergy: string
  spellCheck: boolean
  editorTextSize: number
  voiceReplies: boolean
  speechRate: number
  onboardingComplete: boolean
  useMemoryForDigDeeper: boolean
  autoJournalTalk: boolean
  autoGenerateMood: boolean
  speechToTextModel: 'whisper' | 'parakeet-ctc' | 'nemotron'
  handwritingOcrModel: 'pp-ocrv5-mobile' | 'florence-2-base'
}

export const defaultUserPreferences: UserPreferences = {
  defaultMood: 'Thoughtful',
  defaultEnergy: 'Steady',
  spellCheck: true,
  editorTextSize: 16,
  voiceReplies: true,
  speechRate: 0.94,
  onboardingComplete: false,
  useMemoryForDigDeeper: false,
  autoJournalTalk: false,
  autoGenerateMood: false,
  speechToTextModel: 'parakeet-ctc',
  handwritingOcrModel: 'pp-ocrv5-mobile',
}

export function loadUserPreferences(): UserPreferences {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem('memory-preferences') ?? 'null')
    if (typeof value !== 'object' || value === null) return defaultUserPreferences
    const stored = value as Partial<UserPreferences>
    return {
      defaultMood: typeof stored.defaultMood === 'string' && moodOptions.includes(stored.defaultMood)
        ? stored.defaultMood
        : defaultUserPreferences.defaultMood,
      defaultEnergy: typeof stored.defaultEnergy === 'string' && energyOptions.includes(stored.defaultEnergy)
        ? stored.defaultEnergy
        : defaultUserPreferences.defaultEnergy,
      spellCheck: typeof stored.spellCheck === 'boolean' ? stored.spellCheck : defaultUserPreferences.spellCheck,
      editorTextSize: stored.editorTextSize === 15 || stored.editorTextSize === 16 || stored.editorTextSize === 18
        ? stored.editorTextSize
        : defaultUserPreferences.editorTextSize,
      voiceReplies: typeof stored.voiceReplies === 'boolean' ? stored.voiceReplies : defaultUserPreferences.voiceReplies,
      speechRate: stored.speechRate === 0.85 || stored.speechRate === 0.94 || stored.speechRate === 1.05
        ? stored.speechRate
        : defaultUserPreferences.speechRate,
      onboardingComplete: typeof stored.onboardingComplete === 'boolean' ? stored.onboardingComplete : defaultUserPreferences.onboardingComplete,
      useMemoryForDigDeeper: typeof stored.useMemoryForDigDeeper === 'boolean' ? stored.useMemoryForDigDeeper : defaultUserPreferences.useMemoryForDigDeeper,
      autoJournalTalk: typeof stored.autoJournalTalk === 'boolean' ? stored.autoJournalTalk : defaultUserPreferences.autoJournalTalk,
      autoGenerateMood: typeof stored.autoGenerateMood === 'boolean' ? stored.autoGenerateMood : defaultUserPreferences.autoGenerateMood,
      speechToTextModel: stored.speechToTextModel === 'whisper' || stored.speechToTextModel === 'nemotron' || stored.speechToTextModel === 'parakeet-ctc'
        ? stored.speechToTextModel
        : defaultUserPreferences.speechToTextModel,
      handwritingOcrModel: stored.handwritingOcrModel === 'florence-2-base' || stored.handwritingOcrModel === 'pp-ocrv5-mobile'
        ? stored.handwritingOcrModel
        : defaultUserPreferences.handwritingOcrModel,
    }
  } catch {
    return defaultUserPreferences
  }
}
