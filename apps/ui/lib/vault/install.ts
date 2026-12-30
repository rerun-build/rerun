import 'server-only'

import { type VaultItemSummary, type VaultSkill, vaultAccountLabel, engineSlug } from '@rerun/contracts'

import type { EngineConnection } from '@/lib/engine/types'
import { attachVaultItem, createVaultItem, deleteVaultToken, getVaultItem, patchVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { type AccountRef, type CompileResult, compileServiceParts } from '@/lib/services/compiler'
import type { ServiceInstanceTarget } from '@/lib/services/instances'
import { type ServiceManifest, type ServiceSkill, getMethod, skillQuotesAccount } from '@/lib/services/manifest'
import { sameMcpHost } from '@/lib/vault/mcp-target'

// What `${agent.id}` becomes in a Vault item: the engine resolves it to whichever coworker calls.
export const VAULT_AGENT_REF = '${RERUN_AGENT_ID}'

// The kinds of sign-in the Vault holds. Paid apps still install in the coworker's own folder: their
// accounts are the workspace's already, in Supabase.
export const VAULT_METHOD_KINDS: ReadonlySet<string> = new Set(['oauth', 'key', 'stdio', 'none', 'managed', 'composio'])

// The slug the engine would give the skill, so an item's skill lands where an install of the same
// app on the coworker itself would have put it.
export function vaultSkills(skills: ServiceSkill[]): VaultSkill[] {
    const seen = new Set<string>()
    const out: VaultSkill[] = []
    for (const skill of skills) {
        const slug = engineSlug(skill.name) || 'skill'
        if (seen.has(slug) || !skill.body.trim()) continue
        seen.add(slug)
        out.push({ slug, name: skill.name, description: skill.description, body: skill.body })
    }
    return out
}

// The first account of an app is only spoken of by a name a person gave it: any other label on it is
// the box's own, like the coworker it came from.
function accountOf(item: Pick<VaultItemSummary, 'instanceId' | 'label' | 'customLabel'>): AccountRef {
    return item.instanceId ? { instanceId: item.instanceId, label: vaultAccountLabel(item) } : { label: item.customLabel }
}

// The skills of an account whose name or instance changed, or null when none of them speaks of it.
export function accountSkillsOf(manifest: ServiceManifest, item: Pick<VaultItemSummary, 'authMethodId' | 'config' | 'instanceId' | 'label' | 'customLabel' | 'skills'>): VaultSkill[] | null {
    const method = getMethod(manifest, item.authMethodId)
    if (item.skills.length === 0 || !manifest.skills.some(skill => skillQuotesAccount(skill, method))) return null
    return vaultSkills(compileServiceParts(manifest, item.config, method.id, VAULT_AGENT_REF, accountOf(item)).skills)
}

// The entry's own record of the choice, else what its servers say once one of them carries it.
function askedOn(item: Pick<VaultItemSummary, 'askBeforeWriting' | 'mcpServers'>): boolean | undefined {
    if (item.askBeforeWriting !== undefined) return item.askBeforeWriting
    const servers = item.mcpServers ?? []
    return servers.some(server => server.askBeforeWriting !== undefined) ? servers.some(server => server.askBeforeWriting === true) : undefined
}

type ServerTarget = Pick<VaultItemSummary['mcpServers'][number], 'name' | 'url'>

// Whether a server of the app now reaches another host than the one it had.
function reachesAnotherHost(servers: ServerTarget[], former: ServerTarget[]): boolean {
    if (former.length === 0) return false
    return servers.some(server => {
        const namesakes = former.filter(({ name }) => name === server.name)
        return !(namesakes.length > 0 ? namesakes : former).some(({ url }) => sameMcpHost(url, server.url))
    })
}

export type VaultInstall = {
    conn: EngineConnection
    manifest: ServiceManifest
    values: Record<string, string>
    authMethodId?: string
    instance?: ServiceInstanceTarget & { label?: string }
    // The item to compile again, or none to create one.
    itemId?: string | null
    // The coworker installing it, attached to the item; none when it is added from the Vault itself.
    engineAgentId?: string
    createdBy?: string | null
}

// The install of a catalog app as a Vault item: compiled once, without any coworker's id in it, and
// held on the box for every coworker attached to it.
export async function compileIntoVault(install: VaultInstall): Promise<CompileResult & { item: VaultItemSummary }> {
    const { conn, manifest, values, authMethodId, instance, itemId, engineAgentId } = install
    const current = itemId ? await getVaultItem(conn, itemId) : null
    const compiled = compileServiceParts(manifest, values, authMethodId, VAULT_AGENT_REF, current ? accountOf(current) : { instanceId: instance?.instanceId, label: instance?.label })
    // "Ask before posting" as the person set it survives a recompile, which would bring back the catalog's
    // default, on every server compiled: one renamed or added is held too, and so are the servers of an
    // entry a refused key emptied, which only the entry itself still remembers.
    const asked = current ? askedOn(current) : undefined
    const fields = {
        status: compiled.status,
        authMethodId: compiled.authMethodId,
        config: compiled.config,
        mcpServers: asked === undefined ? compiled.servers : compiled.servers.map(server => ({ ...server, askBeforeWriting: asked })),
        ...(asked === undefined ? {} : { askBeforeWriting: asked }),
        skills: vaultSkills(compiled.skills),
    }
    // The account an entry is connected to survives a recompile, so that signing in again can replace it.
    const held = current?.composio?.toolkit === compiled.composio?.toolkit ? current?.composio : undefined
    const composio = compiled.composio && { ...held, ...compiled.composio }
    // So do the scopes a call was refused for, while the entry still signs in at the same address.
    const heldScopes = current?.oauth && current.oauth.url === compiled.oauth?.url ? { extraScopes: current.oauth.extraScopes, missingScopes: current.oauth.missingScopes } : {}
    const oauth = compiled.oauth && { ...compiled.oauth, ...Object.fromEntries(Object.entries(heldScopes).filter(([, scopes]) => scopes?.length)) }
    const targets = { oauth, managed: compiled.managed, composio, app: compiled.app }

    let item: VaultItemSummary
    if (itemId && current) {
        // A recompile only adds or replaces values: a secret left blank in the form keeps the one held.
        // Another sign-in method is another set of variables, another host asks for its own: the old ones go.
        const renewed = current.authMethodId !== compiled.authMethodId || reachesAnotherHost(compiled.servers, current.mcpServers ?? [])
        const stale = renewed ? current.envKeys.filter(key => !(key in compiled.env)) : []
        if (Object.keys(compiled.env).length > 0 || stale.length > 0) await updateVaultItemEnv(conn, itemId, { set: compiled.env, remove: stale })
        if (current.oauth && current.oauth.url !== compiled.oauth?.url && current.tokens.includes(current.oauth.serverName)) await deleteVaultToken(conn, itemId, current.oauth.serverName)
        item = await patchVaultItem(conn, itemId, { ...fields, ...targets })
        if (engineAgentId && !item.sharedWithAll && !item.agentIds.includes(engineAgentId)) item = await attachVaultItem(conn, itemId, engineAgentId)
    } else {
        item = await createVaultItem(conn, {
            kind: 'service',
            slug: manifest.slug,
            name: manifest.name,
            ...(instance?.label ? { label: instance.label } : {}),
            ...(instance ? { instanceId: instance.instanceId } : {}),
            ...fields,
            ...Object.fromEntries(Object.entries(targets).filter(([, target]) => target)),
            agentIds: engineAgentId ? [engineAgentId] : [],
            createdBy: install.createdBy ?? null,
            env: compiled.env,
        })
    }
    return { toolNames: compiled.toolNames, ...targets, composio: compiled.composio, item }
}
