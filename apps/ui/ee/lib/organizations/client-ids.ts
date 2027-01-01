import { z } from 'zod'

const CLIENTS_AT_ONCE = 500

export const workspaceIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)

// The clients one change moves together.
export const clientIdsSchema = z.array(workspaceIdSchema).min(1).max(CLIENTS_AT_ONCE)
