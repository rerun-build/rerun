import { engineMemoriesListSchema, type EngineConnection, type EngineMemory } from '../types'
import { request } from './http'

export async function listMemories(conn: EngineConnection, agentId: string): Promise<EngineMemory[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/memories`, { method: 'GET' }, d => engineMemoriesListSchema.parse(d).memories)
}

export async function createMemory(conn: EngineConnection, agentId: string, params: { content: string; kind?: string; tags?: string[] }): Promise<{ id?: string }> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/memories`, { method: 'POST', body: JSON.stringify(params) }, d => d as { id?: string })
}

export async function recallMemories(conn: EngineConnection, agentId: string, params: { query: string; limit?: number }): Promise<EngineMemory[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/memories/recall`, { method: 'POST', body: JSON.stringify(params) }, d => engineMemoriesListSchema.parse(d).memories)
}

export async function clearMemories(conn: EngineConnection, agentId: string): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/memories`, { method: 'DELETE' }, () => null)
}

export async function updateMemory(conn: EngineConnection, agentId: string, memoryId: string, content: string): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/memories/${encodeURIComponent(memoryId)}`, { method: 'PATCH', body: JSON.stringify({ content }) }, () => null)
}

export async function deleteMemory(conn: EngineConnection, agentId: string, memoryId: string): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/memories/${encodeURIComponent(memoryId)}`, { method: 'DELETE' }, () => null)
}
