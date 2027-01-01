import type { Hono } from 'hono'
import { MAX_PUBLISHED_FILE_BYTES, publishedCopySchema } from '@rerun/contracts'
import { publishedDir, sharedDir, workspaceDir } from '../../config/paths.js'
import { copyPublishedVersion } from '../../files/published.js'
import { requireAgent } from '../agent-param.js'
import { createFilesRouter } from './files.js'

// What a coworker published, as its link serves it: read, written and removed like any folder of the
// machine, plus the copy that makes a new version out of the coworker's own files.
export function createPublishedRouter(): Hono {
    const router = createFilesRouter(c => publishedDir(requireAgent(c)), undefined, MAX_PUBLISHED_FILE_BYTES)

    router.post('/copy', async c => {
        const agentId = requireAgent(c)
        const { scope, paths, slug, version } = publishedCopySchema.parse(await c.req.json())
        const from = scope === 'shared' ? sharedDir() : workspaceDir(agentId)
        return c.json({ sizes: await copyPublishedVersion({ from, paths, to: publishedDir(agentId), slug, version }) }, 201)
    })

    return router
}
