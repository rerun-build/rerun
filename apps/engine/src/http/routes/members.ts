import { engineSetHealthSharingSchema, MEMBER_INSTRUCTIONS_MAX, parseMemberInstructions, sendHealthDaysSchema, validTimeZone } from '@rerun/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import { readMemberInstructions, saveMemberInstructions } from '../../db/repos/members.js'
import { addHealthDays, forgetHealthData, readHealthSharing, setHealthSharing } from '../../health-data/store.js'
import { badRequest } from '../../lib/errors.js'

// The hub is the only caller and names the person signed in, never one a browser chose.
export const memberRoutes = new Hono()

const memberIdSchema = z.string().min(1).max(64)

function memberIdOf(raw: string | undefined): string {
    const parsed = memberIdSchema.safeParse(raw)
    if (!parsed.success) throw badRequest('A member id is 1 to 64 characters.')
    return parsed.data
}

memberRoutes.get('/:memberId/instructions', async c => c.json({ instructions: await readMemberInstructions(memberIdOf(c.req.param('memberId'))) }))

memberRoutes.put('/:memberId/instructions', async c => {
    const id = memberIdOf(c.req.param('memberId'))
    const body = (await c.req.json().catch(() => null)) as { instructions?: unknown } | null
    const parsed = parseMemberInstructions(body?.instructions)
    if (!parsed.ok) throw badRequest(parsed.reason === 'tooLong' ? `Instructions are at most ${MEMBER_INSTRUCTIONS_MAX} characters.` : 'instructions must be a text or null.')
    await saveMemberInstructions(id, parsed.instructions)
    return c.json({ instructions: parsed.instructions })
})

memberRoutes.get('/:memberId/health-data', async c => c.json(await readHealthSharing(memberIdOf(c.req.param('memberId')))))

memberRoutes.put('/:memberId/health-data', async c => {
    const id = memberIdOf(c.req.param('memberId'))
    const parsed = engineSetHealthSharingSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) throw badRequest('Invalid health sharing.')
    return c.json(await setHealthSharing(id, parsed.data))
})

memberRoutes.post('/:memberId/health-data/days', async c => {
    const id = memberIdOf(c.req.param('memberId'))
    const parsed = sendHealthDaysSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success || !validTimeZone(parsed.data.timezone)) throw badRequest('Invalid health days.')
    return c.json(await addHealthDays(id, parsed.data))
})

memberRoutes.delete('/:memberId/health-data', async c => {
    await forgetHealthData(memberIdOf(c.req.param('memberId')))
    return c.json({ sharing: null })
})
