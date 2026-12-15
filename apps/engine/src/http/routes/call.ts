import { voiceCallSchema } from '@rerun/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import { endCall } from '../../runtime/call/call-session.js'

const callBodySchema = z.object({ callId: voiceCallSchema.shape.id })

// A voice call keeps the coworker's CLI open between its turns: the phone lets it go on hang-up.
export const callRoutes = new Hono()

callRoutes.post('/call/end', async c => {
    const { callId } = callBodySchema.parse(await c.req.json())
    return c.json({ closed: endCall(c.req.param('id')!, callId) })
})
