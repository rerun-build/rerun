import { Hono } from 'hono'
import { storageClearRequestSchema } from '@rerun/contracts'
import { clearStorage, storageReading } from '../../runtime/resources/storage.js'

export const storageRoutes = new Hono()

// What fills the disk, as last measured. A measure starts when that one is old, or on `fresh=1`; the
// page asks again while `measuring` is true.
storageRoutes.get('/', c => c.json(storageReading({ fresh: c.req.query('fresh') === '1' })))

storageRoutes.post('/clear', async c => {
    const parsed = storageClearRequestSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: 'invalid clear request' }, 400)
    return c.json({ freedBytes: await clearStorage(parsed.data.target, parsed.data.cache) })
})
