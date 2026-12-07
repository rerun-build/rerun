import { logger } from '../../lib/logger.js'

export function section(tag: string, body: string): string {
    return body.trim() ? `<${tag}>\n${body.trim()}\n</${tag}>` : ''
}

export const joinSections = (parts: string[]) => parts.filter(Boolean).join('\n\n')

// One store that cannot be read (a corrupt skill folder, a locked database, the hub away) must not take
// down the run: its section is left out of the prompt, and the log says which one and why.
export async function readOrLeaveOut<T>(sectionName: string, agentId: string, read: Promise<T>, fallback: T): Promise<T> {
    try {
        return await read
    } catch (err) {
        logger.warn({ err, agent: agentId, section: sectionName }, 'system prompt section left out')
        return fallback
    }
}
