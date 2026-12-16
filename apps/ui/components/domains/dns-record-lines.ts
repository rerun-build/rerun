import type { DnsRecord } from './DnsRecordFields'

// The records as plain text, one per line and every value whole, the way they go into a prompt.
export function dnsRecordLines(records: readonly DnsRecord[]): string {
    const typeWidth = Math.max(...records.map(record => record.type.length))
    return records.map(({ type, name, value, priority }) => `${type.padEnd(typeWidth)}  ${name}  →  ${value}${priority == null ? '' : `  (priority ${priority})`}`).join('\n')
}
