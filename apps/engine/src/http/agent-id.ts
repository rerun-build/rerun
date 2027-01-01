import { agentExists } from '../agents/loader.js'
import { notFound } from '../lib/errors.js'

export function existingAgentId(id: string | undefined): string {
    if (!id || !agentExists(id)) throw notFound('agent')
    return id
}
