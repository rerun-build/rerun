import { FOREMAN_AGENT_ID } from '@rerun/contracts'

/** What General keeps its draft, its queue and its voice messages under, whatever id its row gets from the server. */
export const FOREMAN_GENERAL_UID = 'foreman'

export const foremanThreadUid = (sessionId: string) => `foreman:${sessionId}`

// A file lands in the Chief of Staff's own workspace on the engine, where its tools can open the path
// the message names.
export const FOREMAN_UPLOAD_TARGET = { kind: 'agent', agentId: FOREMAN_AGENT_ID } as const
