'use client'

import { createContext } from 'react'

// The conversation the cards of shown tasks sit in: whose tasks they are, and where a run started from
// them is written. Without it (a transcript only read) they stay plain steps.
export type TaskConversation = { agentId: string; sessionId: string | null }

export const TaskConversationContext = createContext<TaskConversation | null>(null)
