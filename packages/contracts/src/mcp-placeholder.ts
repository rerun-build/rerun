import type { McpServer } from './agent.js'

// A value of an MCP server reads a variable of the coworker, or of its Vault item, as `${VAR}`. Written
// `${file:VAR}`, the server gets the path of a file the engine writes the variable into, for a server
// that takes its credential as a file (`GOOGLE_APPLICATION_CREDENTIALS`).
export const MCP_PLACEHOLDER = /\$\{(file:)?([A-Za-z_][A-Za-z0-9_]*)\}/g

const WHOLE_PLACEHOLDER = /^(?:Bearer )?\$\{(?:file:)?[A-Za-z_][A-Za-z0-9_]*\}$/

export function isMcpPlaceholder(value: string): boolean {
    return WHOLE_PLACEHOLDER.test(value)
}

export function mcpPlaceholderNames(value: string): string[] {
    return [...value.matchAll(MCP_PLACEHOLDER)].map(match => match[2])
}

export function mcpServerVariables({ url, command, args, headers, env }: Pick<McpServer, 'url' | 'command' | 'args' | 'headers' | 'env'>): string[] {
    const values = [url ?? '', command ?? '', ...args, ...Object.values(headers), ...Object.values(env)]
    return [...new Set(values.flatMap(mcpPlaceholderNames))]
}

export function renameMcpPlaceholders(value: string, rename: (name: string) => string | undefined): string {
    return value.replace(MCP_PLACEHOLDER, (whole, file: string | undefined, name: string) => {
        const next = rename(name)
        return next ? `\${${file ?? ''}${next}}` : whole
    })
}

// A value cut where it reads a variable, for a card that shows which part of it is not fixed:
// `--token ${API_TOKEN}` is the text `--token ` then the variable `${API_TOKEN}`.
export function mcpPlaceholderParts(value: string): { text: string; variable: boolean }[] {
    const parts: { text: string; variable: boolean }[] = []
    let last = 0
    for (const match of value.matchAll(MCP_PLACEHOLDER)) {
        if (match.index > last) parts.push({ text: value.slice(last, match.index), variable: false })
        parts.push({ text: match[0], variable: true })
        last = match.index + match[0].length
    }
    if (last < value.length) parts.push({ text: value.slice(last), variable: false })
    return parts
}
