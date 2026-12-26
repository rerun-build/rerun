import { readFile } from 'node:fs/promises'
import { logger } from '../../lib/logger.js'
import { listAgentIdsOnDisk, writeFileAtomic } from './files.js'
import type { StepIo } from './io.js'
import { configPath } from './layout.js'

// Frozen: data-dir step 18, see `steps/io.ts`. Sound (26/12/2026) is on by default, so a coworker a
// person had put on the "Chat only" preset before it existed would have started making sound files on
// its ChatGPT plan. Its `config.json` gets `sound: false`, as the preset writes it today.

// The families "Chat only" switched off on 26/12/2026, Sound aside.
const CHAT_ONLY_OFF = ['filesystem', 'shared', 'shell', 'web', 'db', 'sharedDb', 'schedule', 'trigger', 'delegate', 'callAgent', 'createAgent', 'browser', 'vision', 'suggestService', 'hub', 'computer', 'remoteComputers', 'paidData', 'meetings']

// What the Chief of Staff always keeps, whatever the preset: never a sign of one.
const FOREMAN_LOCKED = ['hub', 'cards', 'askUser', 'requestApproval', 'requestSecret', 'suggestService', 'team', 'callAgent', 'createAgent', 'notify', 'quickReplies']

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// A family missing from the file came after the preset was written and is not held against it, but the
// shell switched off in writing says a preset, or a person, wrote the file.
function onChatOnly(config: Record<string, unknown>, tools: Record<string, unknown>): boolean {
    if (config.readOnly === true || tools.shell !== false) return false
    const foreman = config.kind === 'foreman'
    if (CHAT_ONLY_OFF.some(family => !(foreman && FOREMAN_LOCKED.includes(family)) && tools[family] === true)) return false
    const self = isObject(config.selfImprovement) ? config.selfImprovement.enabled : undefined
    return foreman || self === false
}

// The file is read and written as it is, never through a schema: one frozen before today's families
// would drop the ones it does not know. A config that does not read is left as it is.
export async function soundChatOnly(io: StepIo): Promise<void> {
    for (const id of await listAgentIdsOnDisk(io.dataDir)) {
        try {
            const path = configPath(io.dataDir, id)
            const config: unknown = JSON.parse(await readFile(path, 'utf8'))
            if (!isObject(config) || !isObject(config.tools) || 'sound' in config.tools || !onChatOnly(config, config.tools)) continue
            const next = { ...config, tools: { ...config.tools, sound: false } }
            await writeFileAtomic(path, `${JSON.stringify(next, null, 4)}\n`, 0o600)
            logger.info({ agent: id }, 'Sound left off for a coworker on the Chat only preset')
        } catch (err) {
            logger.warn({ agent: id, err: (err as Error).message }, 'Sound switch left as it is for a coworker')
        }
    }
}
