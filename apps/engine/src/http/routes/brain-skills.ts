import { Hono } from 'hono'
import { brainSkillAudienceUpdateSchema, brainSkillCreateSchema, brainSkillEditorsUpdateSchema, brainSkillShareSchema, brainSkillUpdateSchema } from '@rerun/contracts'
import { agentExists } from '../../agents/loader.js'
import { notFound } from '../../lib/errors.js'
import { createBrainSkill, deleteBrainSkill, listBrainSkills, readBrainSkill, setBrainSkillAudience, setBrainSkillEditors, shareAgentSkillToBrain, updateBrainSkill } from '../../skills/brain.js'

// The skills of the Brain, each used by its audience: the whole workspace, or chosen Boxes and
// coworkers, and written by people and the coworkers named its editors. Like the pages, the hub is the
// only caller and passes who the person is as the author.
export const brainSkillRoutes = new Hono()

brainSkillRoutes.get('/', async c => c.json({ skills: await listBrainSkills() }))

brainSkillRoutes.post('/', async c => {
    const input = brainSkillCreateSchema.parse(await c.req.json())
    return c.json(await createBrainSkill(input), 201)
})

brainSkillRoutes.post('/share', async c => {
    const input = brainSkillShareSchema.parse(await c.req.json())
    if (!agentExists(input.agentId)) throw notFound('agent')
    return c.json(await shareAgentSkillToBrain(input.agentId, input.slug, input.author, input.audience), 201)
})

brainSkillRoutes.get('/:slug', async c => c.json(await readBrainSkill(c.req.param('slug'))))

brainSkillRoutes.patch('/:slug', async c => {
    const patch = brainSkillUpdateSchema.parse(await c.req.json())
    return c.json(await updateBrainSkill(c.req.param('slug'), patch))
})

brainSkillRoutes.put('/:slug/audience', async c => {
    const { audience } = brainSkillAudienceUpdateSchema.parse(await c.req.json())
    return c.json(await setBrainSkillAudience(c.req.param('slug'), audience))
})

// The coworkers that may change what the skill says, by engine agent id. Who uses it stays the audience's.
brainSkillRoutes.put('/:slug/editors', async c => {
    const { editors } = brainSkillEditorsUpdateSchema.parse(await c.req.json())
    return c.json(await setBrainSkillEditors(c.req.param('slug'), editors))
})

brainSkillRoutes.delete('/:slug', async c => {
    await deleteBrainSkill(c.req.param('slug'))
    return c.body(null, 204)
})
