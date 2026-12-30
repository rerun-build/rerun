import { mkdir } from 'node:fs/promises'
import { readProviderSwitchEntry } from '@rerun/contracts'
import { migrate } from '../../db/migrate.js'
import { agentConfigSchema } from '../../agents/types.js'
import { writeAgentConfig } from '../../agents/config-write.js'
import { agentDir } from '../../config/paths.js'
import { clearAgentCache, getAgent } from '../../agents/registry.js'
import { createSession } from '../../db/repos/sessions.js'
import { listMessages } from '../../db/repos/messages.js'
import { createConnection } from '../../connections/store.js'
import { clearBoxBackups, writeBoxBackups } from '../../connections/backups.js'
import { forgetCredentialRejected } from '../../connections/credential-rejections.js'
import { clearPlanLimitLatch } from '../../connections/plan-limits.js'
import { runAgent } from '../loop.js'
import type { BackupTurns } from './backup-turns.js'

// The coworker of the backup tests (loop.backup*.test.ts), on three Claude keys. Imported once the
// test file has set its data dir and its mocks.

export const BACKUP_AGENT_ID = 'backupagent'

export type BackupConnections = { primary: string; backup: string; second: string }

async function connect(name: string): Promise<string> {
    const connection = await createConnection({ name, provider: 'anthropic', models: ['claude-opus-4-8', 'claude-sonnet-4-8'], extraModels: [], keys: { ANTHROPIC_API_KEY: 'sk-ant-test' } } as never)
    return connection.id
}

export async function setUpBackupAgent(): Promise<BackupConnections> {
    await migrate()
    const connections = { primary: await connect('Claude'), backup: await connect('Work Claude'), second: await connect('Spare Claude') }
    await mkdir(agentDir(BACKUP_AGENT_ID), { recursive: true })
    await writeAgentConfig(BACKUP_AGENT_ID, agentConfigSchema.parse({ name: 'backup', connectionId: connections.primary, provider: 'anthropic', model: 'claude-opus-4-8' }))
    return connections
}

export async function listTwoBackups({ backup, second }: BackupConnections): Promise<void> {
    clearAgentCache()
    await writeBoxBackups({
        backups: [
            { connectionId: backup, model: 'claude-sonnet-4-8' },
            { connectionId: second, model: 'claude-opus-4-8' },
        ],
        rerunCreditLastResort: false,
    })
}

export async function forgetBackupTurns(turns: BackupTurns, { primary, backup, second }: BackupConnections): Promise<void> {
    turns.sent.length = 0
    turns.prompts.length = 0
    turns.signals.length = 0
    turns.callers.length = 0
    turns.efforts.length = 0
    turns.answers.clear()
    for (const connection of [primary, backup, second]) {
        clearPlanLimitLatch(connection)
        forgetCredentialRejected(connection)
    }
    await clearBoxBackups()
}

export async function send(message: string, sessionId?: string, override?: Parameters<typeof runAgent>[3]) {
    const session = sessionId ?? (await createSession(BACKUP_AGENT_ID, message)).id
    const run = await runAgent(await getAgent(BACKUP_AGENT_ID), session, message, override, undefined, undefined, { source: 'chat' })
    return { run, sessionId: session, outcome: await run.settled }
}

export async function chain(run: Awaited<ReturnType<typeof send>>['run']) {
    const attempts = [run]
    let outcome = await run.attempt
    while (outcome.kind === 'handover') {
        attempts.push(outcome.next)
        outcome = await outcome.next.attempt
    }
    return attempts
}

export const storedSwitches = (rows: Awaited<ReturnType<typeof listMessages>>) => rows.flatMap(row => (row.toolCallsJson ? (JSON.parse(row.toolCallsJson) as unknown[]).map(readProviderSwitchEntry).filter(Boolean) : []))
