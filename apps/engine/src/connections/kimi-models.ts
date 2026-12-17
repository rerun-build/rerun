import { kimiHost } from '../agents/acp/kimi-host.js'
import { acpModelsReader } from './acp-models.js'
import { recordKimiSession } from './kimi-account.js'
import { ensureKimiAuth } from './kimi-auth.js'

const kimiModels = acpModelsReader('kimi', async connection => {
    await ensureKimiAuth(connection)
    const host = kimiHost(connection.id)
    const session = await host.newSession([])
    recordKimiSession(connection.id, session)
    await host.deleteSession(session.sessionId)
})

export const refreshKimiModels = kimiModels.refresh
export const refreshStaleKimiModels = kimiModels.refreshStale
