import { defineConfig } from 'vitest/config'

export default defineConfig({
    define: { __RERUN_CHANNEL__: '"dev"', __RERUN_DEFAULT_SERVER_URL__: '""' },
    // The link tests wait up to 10 s for a socket to come online: a cold start on Windows needs more than the default 5 s.
    test: { include: ['test/**/*.test.ts'], testTimeout: 20_000 },
})
