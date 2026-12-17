import type { Provider } from '@rerun/contracts'
import { acquireClaudeLease, ensureFreshClaudeToken } from './claude-token.js'
import { ensureCodexAuth } from './codex-auth.js'
import { ensureAgyAuth } from './agy-auth.js'
import { ensureKimiAuth } from './kimi-auth.js'
import type { LoadedConnection } from './types.js'

// The CLI providers read their credential off disk or env at spawn time, so a token that lapsed
// since the last call has to be refreshed before the process starts, not by it. The returned
// release is called once that process is gone: until then a Claude refresh would revoke its token.
export async function ensureCliAuth(provider: Provider, connection: LoadedConnection | null): Promise<() => void> {
    if (provider === 'claude') {
        await ensureFreshClaudeToken(connection)
        return acquireClaudeLease(connection)
    }
    if (provider === 'codex') await ensureCodexAuth(connection)
    if (provider === 'antigravity') await ensureAgyAuth(connection)
    if (provider === 'kimi') await ensureKimiAuth(connection)
    return () => {}
}
