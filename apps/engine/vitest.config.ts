import { defineConfig } from 'vitest/config'

export default defineConfig({
    test: {
        // The first test of a file also loads the code it runs, seconds on a busy machine. A test that measures a
        // duration does it itself.
        testTimeout: 30_000,
        hookTimeout: 30_000,
        // Run through Vite rather than loaded as is, so a test can stand in for the Agent SDK it
        // drives and read the prompt it builds (`claude-history-blocks.test.ts`).
        server: { deps: { inline: ['ai-sdk-provider-claude-code'] } },
        coverage: {
            provider: 'v8',
            include: ['src/**/*.ts'],
            exclude: [
                'src/**/*.test.ts',
                'src/**/__fixtures__/**',
                'src/cli/bin.ts',
                'src/cli/commands/doctor.ts',
                'src/cli/commands/migrate.ts',
                'src/cli/commands/run.ts',
                'src/**/types.ts',
                'src/db/schema.ts',
            ],
            reporter: ['text-summary', 'text', 'html'],
            thresholds: { lines: 98, statements: 96, functions: 95, branches: 92 },
        },
    },
})
