import type { AgentStatus } from '@rerun/contracts'

// A coworker as the chat, the Home and the avatars draw it.
export type Coworker = { id: string; kind: 'foreman' | 'coworker'; name: string; status: AgentStatus }

export type RunPhase = 'waking' | 'thinking' | 'working' | 'writing'
