import { slugify } from '@rerun/contracts'

const SERVER_NAME_MAX = 64

// The server name the model sees the tools of a Vault entry under: `<name>_<tool>`.
export function vaultServerName(name: string): string {
    return slugify(name, { maxLength: SERVER_NAME_MAX }) || 'mcp'
}
