import type { ConnectionConfig } from '@rerun/contracts'

export { connectionConfigSchema } from '@rerun/contracts'
export type { ConnectionConfig, ConnectionSummary } from '@rerun/contracts'

// The credentials live in `env`, never in `config` — nothing that reaches the API carries them.
export type LoadedConnection = {
    id: string
    config: ConnectionConfig
    env: Record<string, string>
}
