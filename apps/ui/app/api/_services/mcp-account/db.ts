import { z } from 'zod'

import { agentDataBase, executeDb as engineExecuteDb, listDbTables as engineListDbTables, queryDb as engineQueryDb, SPACE_DATA_BASE } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { mcpArg, parseArgs } from '@/lib/mcp/args'

import { resolveAgentTarget } from '../chat.service'
import { resolveSpaceTarget } from '../space.service'
import type { AccountToolHandler } from './context'

type SqlParam = string | number | boolean | null

function asSqlParams(v: unknown): SqlParam[] {
    if (!Array.isArray(v)) return []
    return v.filter((p): p is SqlParam => p === null || typeof p === 'string' || typeof p === 'number' || typeof p === 'boolean')
}

function asSqlStatements(v: unknown): { sql: string; params: SqlParam[] }[] | undefined {
    if (!Array.isArray(v)) return undefined
    const statements = v.flatMap(entry => {
        if (!entry || typeof entry !== 'object') return []
        const { sql, params } = entry as { sql?: unknown; params?: unknown }
        return typeof sql === 'string' && sql ? [{ sql, params: asSqlParams(params) }] : []
    })
    return statements.length > 0 ? statements : undefined
}

const queryFields = { sql: mcpArg.required('sql'), params: mcpArg.read(asSqlParams), limit: mcpArg.clamped(100, 1000) }
const executeFields = { statements: mcpArg.read(asSqlStatements), sql: mcpArg.string(), params: mcpArg.read(asSqlParams) }

const agentArgs = z.object({ agentId: mcpArg.required('agentId') })
const agentQueryArgs = z.object({ agentId: mcpArg.required('agentId'), ...queryFields })
const agentExecuteArgs = z.object({ agentId: mcpArg.required('agentId'), ...executeFields })
const spaceArgs = z.object({ spaceId: mcpArg.required('spaceId') })
const spaceQueryArgs = z.object({ spaceId: mcpArg.required('spaceId'), ...queryFields })
const spaceExecuteArgs = z.object({ spaceId: mcpArg.required('spaceId'), ...executeFields })

type ExecuteInput = { statements: { sql: string; params: SqlParam[] }[] | undefined; sql: string | undefined; params: SqlParam[] }

async function execute(conn: EngineConnection, base: string, { statements, sql, params }: ExecuteInput) {
    if (!statements && !sql) throw new Error('Provide either sql (one statement) or statements (several, applied atomically).')
    return await engineExecuteDb(conn, base, { sql, params, statements })
}

// A coworker's own database, and the one every coworker of the workspace shares.
export const dbTools: Record<string, AccountToolHandler> = {
    list_tables: async ({ actor, args }) => {
        const { agentId } = parseArgs(agentArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        return { tables: await engineListDbTables(conn, agentDataBase(engineAgentId)) }
    },

    db_query: async ({ actor, args }) => {
        const { agentId, sql, params, limit } = parseArgs(agentQueryArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        return await engineQueryDb(conn, agentDataBase(engineAgentId), { sql, params, limit })
    },

    db_execute: async ({ actor, args }) => {
        const { agentId, ...input } = parseArgs(agentExecuteArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'manage', actor)
        return await execute(conn, agentDataBase(engineAgentId), input)
    },

    list_space_tables: async ({ workspaceId, args }) => {
        const { spaceId } = parseArgs(spaceArgs, args)
        const { conn } = await resolveSpaceTarget(spaceId, workspaceId)
        return { tables: await engineListDbTables(conn, SPACE_DATA_BASE) }
    },

    space_db_query: async ({ workspaceId, args }) => {
        const { spaceId, sql, params, limit } = parseArgs(spaceQueryArgs, args)
        const { conn } = await resolveSpaceTarget(spaceId, workspaceId)
        return await engineQueryDb(conn, SPACE_DATA_BASE, { sql, params, limit })
    },

    space_db_execute: async ({ workspaceId, args }) => {
        const { spaceId, ...input } = parseArgs(spaceExecuteArgs, args)
        const { conn } = await resolveSpaceTarget(spaceId, workspaceId)
        return await execute(conn, SPACE_DATA_BASE, input)
    },
}
