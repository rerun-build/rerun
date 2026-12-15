import { mcpPlaceholderNames } from '@rerun/contracts'

import type { AddVaultMcpInput } from '@/app/api/_services/vault-install.service'
import type { Pair } from '@/components/ui/pair-rows'
import { argsHaveSecret, externalizeUrl, hasRef } from '@/lib/engine/mcp-secrets'
import type { EngineMcpServer } from '@/lib/engine/types'
import { vaultServerName } from '@/lib/vault/server-name'

// The fields of the MCP server editor, as typed.
export type ServerForm = { name: string; transport: EngineMcpServer['transport']; command: string; argsText: string; url: string; envText: string; headersText: string; runsOn: string | null }

export const parseArgLines = (text: string): string[] => text.split('\n').map(a => a.trim()).filter(Boolean)

export function parsePairs(text: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const line of text.split('\n')) {
        const trimmed = line.trim()
        if (!trimmed) continue
        const eq = trimmed.indexOf('=')
        if (eq > 0) out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
    }
    return out
}

export const pairsOf = (record: Record<string, string>): Pair[] => Object.entries(record).map(([name, value]) => ({ name, value }))

function decoded(text: string): string {
    try {
        return decodeURIComponent(text)
    } catch {
        return text
    }
}

// The keys of an address go to the entry's `.env` as parameters of its query, which is the one place
// the Vault keeps them: a key in the path or the password of the address leaves the server where it is.
function splitAddressKeys(url: string): { url: string; query: Pair[] } | null {
    const { value, keys } = externalizeUrl(url, 'server')
    if (Object.keys(keys).length === 0) return { url, query: [] }
    const hash = value.indexOf('#')
    const [base, fragment] = hash === -1 ? [value, ''] : [value.slice(0, hash), value.slice(hash)]
    const questionMark = base.indexOf('?')
    if (questionMark === -1) return null
    const kept: string[] = []
    const query: Pair[] = []
    for (const pair of base.slice(questionMark + 1).split('&')) {
        const equals = pair.indexOf('=')
        const paramValue = equals > 0 ? pair.slice(equals + 1) : ''
        const [variable] = mcpPlaceholderNames(paramValue)
        if (variable && paramValue === `\${${variable}}` && keys[variable] !== undefined) query.push({ name: decoded(pair.slice(0, equals)), value: decoded(keys[variable]) })
        else kept.push(pair)
    }
    const address = `${base.slice(0, questionMark)}${kept.length > 0 ? `?${kept.join('&')}` : ''}${fragment}`
    return hasRef(address) ? null : { url: address, query }
}

// A custom server typed in a coworker's MCP tab, as the Vault takes it. Null when the Vault could not
// hold it as it is: a `${VAR}` names a variable of the coworker's own `.env`, which the entry would not
// have, a key among the arguments would stay readable in the entry, and a name the Vault would rename
// (`GitHub` becomes `github`) would no longer be the one typed, nor the one the coworker's own servers
// are checked against. Such a server stays the coworker's own, as before.
export function vaultMcpInputOf(form: ServerForm): AddVaultMcpInput | null {
    const name = form.name.trim()
    if (vaultServerName(name) !== name) return null
    const env = parsePairs(form.envText)
    if (Object.values(env).some(hasRef)) return null
    if (form.transport === 'stdio') {
        const command = form.command.trim()
        const args = parseArgLines(form.argsText)
        if (!command || hasRef(command) || args.some(hasRef) || argsHaveSecret(args)) return null
        return { name, command, args, env: pairsOf(env), ...(form.runsOn ? { runsOn: form.runsOn } : {}) }
    }
    const headers = parsePairs(form.headersText)
    const url = form.url.trim()
    if (!url || hasRef(url) || Object.values(headers).some(hasRef)) return null
    const address = splitAddressKeys(url)
    if (!address) return null
    return { name, url: address.url, transport: form.transport, headers: pairsOf(headers), env: pairsOf(env), query: address.query }
}
