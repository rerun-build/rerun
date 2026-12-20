import type { PlanRings, PlanWindowView } from '@rerun/contracts'

// The marks a model shows under: every provider the engine runs draws one of these.
export type ModelProvider = 'rerun' | 'claude' | 'codex' | 'google' | 'opencode' | 'grok' | 'antigravity' | 'kimi' | 'azure' | 'microsoft' | 'custom'

export type ChipUsage = PlanRings<PlanWindowView>

export type Model = { id: string; label: string; provider: ModelProvider; usage?: ChipUsage }
