import { agyHost } from '../agents/acp/host.js'
import { acpModelsReader } from './acp-models.js'
import { ensureAgyAuth } from './agy-auth.js'
import { recordAgySession } from './agy-account.js'

const agyModels = acpModelsReader('antigravity', async connection => {
    await ensureAgyAuth(connection)
    const host = agyHost(connection.id, 'rerun-readonly')
    const session = await host.newSession([], { antigravity: {} })
    recordAgySession(connection.id, session)
    await host.closeSession(session.sessionId)
})

export const refreshAgyModels = agyModels.refresh
export const refreshStaleAgyModels = agyModels.refreshStale
