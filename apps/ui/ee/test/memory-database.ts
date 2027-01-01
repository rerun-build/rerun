import { fakeSupabase, keeps, writeMethodOf, type SupabaseCall, type SupabaseResult } from '@/test/supabase-fake'

export type MemoryRow = Record<string, unknown>
export type MemoryTables = Record<string, MemoryRow[]>

type Options = {
    // The unique indexes of a table, each a list of columns.
    unique?: Record<string, string[][]>
    defaults?: Record<string, () => MemoryRow>
    // Runs before a call touches the rows: where a test lands what another tab does in between, or
    // answers an error of its own.
    before?: (table: string, calls: readonly SupabaseCall[]) => SupabaseResult | undefined | void
    emails?: Record<string, string>
}

const UNIQUE_VIOLATION = { error: { code: '23505', message: 'duplicate key value violates unique constraint' } }

// A database that keeps what is written to it, on the recording client of test/supabase-fake: reads
// and writes answer from the same rows, filters and unique indexes included. Each call lands when it
// is awaited, so two flows run together interleave the way two requests do.
export function memoryDatabase(tables: MemoryTables, { unique = {}, defaults = {}, before, emails = {} }: Options = {}) {
    let drawn = 0
    const rowsOf = (table: string) => (tables[table] ??= [])
    const shape = (calls: readonly SupabaseCall[], rows: MemoryRow[]): SupabaseResult => {
        const copies = rows.map(row => ({ ...row }))
        if (calls.some(call => call.method === 'single')) return copies.length === 1 ? { data: copies[0] } : { data: null, error: { code: 'PGRST116', message: 'not one row' } }
        if (calls.some(call => call.method === 'maybeSingle')) return { data: copies[0] ?? null }
        return { data: copies }
    }
    // A read never creates the table it reads: a test compares the tables before and after.
    const matching = (table: string, calls: readonly SupabaseCall[]) => (tables[table] ?? []).filter(row => calls.every(call => keeps(row, call)))

    function read(table: string, calls: readonly SupabaseCall[]): SupabaseResult {
        let rows = matching(table, calls)
        const head = calls.some(call => call.method === 'select' && (call.args[1] as { head?: boolean } | undefined)?.head)
        if (head) return { data: null, count: rows.length }
        for (const call of calls.filter(c => c.method === 'order').reverse()) {
            const [column, options] = call.args as [string, { ascending?: boolean } | undefined]
            const direction = options?.ascending === false ? -1 : 1
            rows = [...rows].sort((a, b) => ((a[column] as number) < (b[column] as number) ? -direction : (a[column] as number) > (b[column] as number) ? direction : 0))
        }
        const range = calls.find(call => call.method === 'range')
        if (range) rows = rows.slice(range.args[0] as number, (range.args[1] as number) + 1)
        const limit = calls.find(call => call.method === 'limit')
        if (limit) rows = rows.slice(0, limit.args[0] as number)
        return shape(calls, rows)
    }

    // An upsert leaves a row already there as it is, as `ignoreDuplicates` does.
    function insert(table: string, calls: readonly SupabaseCall[], call: SupabaseCall): SupabaseResult {
        const payload = call.args[0] as MemoryRow | MemoryRow[]
        const written: MemoryRow[] = []
        for (const values of Array.isArray(payload) ? payload : [payload]) {
            drawn += 1
            const row: MemoryRow = { ...defaults[table]?.(), ...values }
            if (row.id === undefined) row.id = `${table}-${drawn}`
            const taken = (unique[table] ?? []).some(columns => rowsOf(table).some(other => columns.every(column => row[column] != null && other[column] === row[column])))
            if (taken && call.method !== 'upsert') return UNIQUE_VIOLATION
            if (taken) continue
            rowsOf(table).push(row)
            written.push(row)
        }
        return Array.isArray(payload) || written.length > 0 ? shape(calls, written) : { data: null }
    }

    // As the RPC does: false while the person's alert under that key is still open.
    function openIncident({ p_user_id, p_source_key }: { p_user_id: string; p_source_key: string }): SupabaseResult {
        const incident = rowsOf('notification_incidents').find(row => row.user_id === p_user_id && row.source_key === p_source_key)
        if (incident && !incident.resolved_at) return { data: false }
        const opened = { opened_at: new Date().toISOString(), resolved_at: null }
        if (incident) Object.assign(incident, opened)
        else rowsOf('notification_incidents').push({ user_id: p_user_id, source_key: p_source_key, ...opened })
        return { data: true }
    }

    // As delete_workspace_role(): the invitations and the members move, then the role goes.
    function deleteWorkspaceRole({ p_workspace_id, p_role_id, p_replacement_id }: { p_workspace_id: number; p_role_id: string; p_replacement_id?: string }): SupabaseResult {
        const holding = (row: MemoryRow) => row.workspace_id === p_workspace_id && row.role_id === p_role_id
        const fallback = p_replacement_id ?? rowsOf('workspace_roles').find(row => row.workspace_id === p_workspace_id && row.default_key === 'member')?.id
        for (const row of rowsOf('workspace_invitations').filter(holding)) row.role_id = fallback
        const moved = p_replacement_id ? rowsOf('workspace_members').filter(holding) : []
        for (const row of moved) row.role_id = p_replacement_id
        tables.workspace_roles = rowsOf('workspace_roles').filter(row => row.id !== p_role_id)
        return { data: moved.map(row => row.user_id) }
    }

    // As reaches_beyond_organization(): a workspace of another organization, or one of Rerun's in use.
    function reachesBeyond({ p_user_id, p_organization_id }: { p_user_id: string; p_organization_id: string }): SupabaseResult {
        const workspaceIds = rowsOf('workspace_members').filter(row => row.user_id === p_user_id).map(row => row.workspace_id)
        const elsewhere = rowsOf('workspaces').filter(row => workspaceIds.includes(row.id) && row.organization_id !== p_organization_id)
        const inUse = (row: MemoryRow) =>
            row.organization_id != null || row.plan !== 'base' || row.subscription_status != null || (row.rerun_topup_micros ?? 0) !== 0 || rowsOf('agents').some(agent => agent.workspace_id === row.id && agent.kind === 'coworker')
        return { data: elsewhere.some(inUse) }
    }

    // As make_access_profile_default(): who followed the previous default stays on it, then the default moves.
    function makeAccessProfileDefault({ p_organization_id, p_profile_id }: { p_organization_id: string; p_profile_id: string }): SupabaseResult {
        const profiles = rowsOf('organization_access_profiles').filter(row => row.organization_id === p_organization_id)
        const next = profiles.find(row => row.id === p_profile_id)
        if (!next) return { data: null, error: { code: 'P0002', message: 'access profile not found' } }
        const previous = profiles.find(row => row.is_default)
        if (previous === next) return { data: null }
        for (const row of rowsOf('workspaces')) if (previous && row.organization_id === p_organization_id && !row.access_profile_id) row.access_profile_id = previous.id
        if (previous) previous.is_default = false
        next.is_default = true
        mirrorDefaultProfiles()
        return { data: null }
    }

    // As make_ai_profile_default(): the same move, for what the coworkers run on.
    function makeAiProfileDefault({ p_organization_id, p_profile_id }: { p_organization_id: string; p_profile_id: string }): SupabaseResult {
        const profiles = rowsOf('organization_ai_profiles').filter(row => row.organization_id === p_organization_id)
        const next = profiles.find(row => row.id === p_profile_id)
        if (!next) return { data: null, error: { code: 'P0002', message: 'ai profile not found' } }
        const previous = profiles.find(row => row.is_default)
        if (previous === next) return { data: null }
        for (const row of rowsOf('workspaces')) if (previous && row.organization_id === p_organization_id && !row.ai_profile_id) row.ai_profile_id = previous.id
        if (previous) previous.is_default = false
        next.is_default = true
        return { data: null }
    }

    // As the trigger does: `workspace_defaults` always says what the default profile says.
    function mirrorDefaultProfiles(): void {
        for (const profile of rowsOf('organization_access_profiles').filter(row => row.is_default)) {
            const organization = rowsOf('organizations').find(row => row.id === profile.organization_id)
            if (organization) organization.workspace_defaults = profile.settings
        }
    }

    // As user_identities(): the accounts asked for, in one go.
    function userIdentities({ p_user_ids }: { p_user_ids: string[] }): SupabaseResult {
        return { data: p_user_ids.filter(id => emails[id]).map(id => ({ id, email: emails[id], user_metadata: {}, app_metadata: {} })) }
    }

    const db = fakeSupabase((table, calls) => {
        const planned = before?.(table, calls)
        if (planned) return planned
        if (table === 'rpc:grant_rerun_topup') {
            const { p_workspace_id, p_micros } = calls[0].args[1] as { p_workspace_id: number; p_micros: number }
            const workspace = rowsOf('workspaces').find(row => row.id === p_workspace_id)
            if (workspace) workspace.rerun_topup_micros = (workspace.rerun_topup_micros as number) + p_micros
            return { data: null }
        }
        if (table === 'rpc:email_domain_is_blocked') return { data: false }
        if (table === 'rpc:open_notification_incident') return openIncident(calls[0].args[1] as { p_user_id: string; p_source_key: string })
        if (table === 'rpc:reaches_beyond_organization') return reachesBeyond(calls[0].args[1] as { p_user_id: string; p_organization_id: string })
        if (table === 'rpc:delete_workspace_role') return deleteWorkspaceRole(calls[0].args[1] as { p_workspace_id: number; p_role_id: string; p_replacement_id?: string })
        if (table === 'rpc:make_access_profile_default') return makeAccessProfileDefault(calls[0].args[1] as { p_organization_id: string; p_profile_id: string })
        if (table === 'rpc:make_ai_profile_default') return makeAiProfileDefault(calls[0].args[1] as { p_organization_id: string; p_profile_id: string })
        if (table === 'rpc:user_identities') return userIdentities(calls[0].args[1] as { p_user_ids: string[] })
        const method = writeMethodOf(calls)
        if (!method) return read(table, calls)
        const write = calls.find(call => call.method === method)!
        if (method === 'insert' || method === 'upsert') {
            const inserted = insert(table, calls, write)
            if (table === 'organization_access_profiles') mirrorDefaultProfiles()
            return inserted
        }
        const rows = matching(table, calls)
        if (method === 'delete') tables[table] = rowsOf(table).filter(row => !rows.includes(row))
        else for (const row of rows) Object.assign(row, write.args[0] as MemoryRow)
        if (table === 'organization_access_profiles') mirrorDefaultProfiles()
        return shape(calls, rows)
    })
    Object.assign(db.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: emails[id] ? { id, email: emails[id], user_metadata: {}, app_metadata: {} } : null } }) } } })
    return { ...db, tables, rows: rowsOf }
}

export type MemoryDatabase = ReturnType<typeof memoryDatabase>
