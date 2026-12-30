import { mcpPlaceholderNames } from '@rerun/contracts'

// The engine fills the variables in before it reads the address: one written in front of the host, as
// its user or its password, decides where the host starts as much as one in the host itself.
function originOf(url: string): string | null {
    if (!URL.canParse(url)) return null
    const { protocol, username, password, host, origin } = new URL(url)
    if (!/^https?:$/.test(protocol) || username || password) return null
    return mcpPlaceholderNames(host).length > 0 ? null : origin
}

// Whether two targets of an MCP server reach the same host: the values typed for one serve the other.
// No address is a command, and an address whose host is not plain is only the same as itself, written the same.
export function sameMcpHost(a: string | undefined, b: string | undefined): boolean {
    if (a === b) return true
    if (!a || !b) return false
    const origin = originOf(a)
    return origin !== null && origin === originOf(b)
}
