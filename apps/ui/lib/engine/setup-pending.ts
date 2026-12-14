import type { EngineAgentDetail } from './types'

// The coworker's install has not run yet: its routines stay off, and running one would start a second
// install beside it.
export const isSetupPending = (detail: EngineAgentDetail) => detail.config.setup.required === true && detail.config.setup.completedAt === null && detail.install.trim().length > 0
