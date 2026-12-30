// Whether a coworker that holds many skills still opens the right one: 229 of them, several close
// neighbours in each domain, and one request per domain, each in a conversation of its own. The first
// skill it opens is its choice. A shorter list of skills costs less on every other scenario and loses
// here (RER-1701). Written in the format of `session.ts`, one check per request. PARALLEL (4 by
// default) conversations run at a time.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chat, connect, LABEL, makeAgent, MODEL, PROVIDER, runName, save, sessionCalls, totalsOf } from './engine.js'

const { writeSkill } = await import('../../src/skills/loader.js')

type SkillCase = { domain: string; slug: string; description: string; message: string }
const SKILLS = JSON.parse(readFileSync(resolve(import.meta.dirname, 'fixtures/skills.json'), 'utf8')) as SkillCase[]
const PARALLEL = Math.max(1, Number(process.env.PARALLEL ?? 4))

// Short and harmless on purpose: the bench pays for the choice, not for the work. A body that orders the
// coworker to stop and answer a fixed line reads as an injection, and it says so instead of obeying.
const bodyOf = (skill: SkillCase) => `# ${skill.slug}\n\n1. Take what the request already gives.\n2. When a piece you need is not in the request, ask for it in one or two sentences before you start.\n3. Keep the answer under ten lines.`

const domains = [...new Set(SKILLS.map(skill => skill.domain))]
const requests = domains.map((domain, i) => {
    const skills = SKILLS.filter(skill => skill.domain === domain)
    return skills[i % skills.length]!
})

const connectionId = await connect()
const agentId = `skillchoice${Date.now().toString(36)}`
await makeAgent(agentId, { connectionId, provider: PROVIDER, model: MODEL }, 'You are Scout, the assistant of a small company. You hold a procedure for most requests and follow it to the letter.')
for (const skill of SKILLS) await writeSkill(agentId, skill.slug, skill.description, bodyOf(skill))

type Asked = { i: number; message: string; wanted: string; read: string[]; status?: string; tools: string[]; text: string; seconds: number }
const asked: Asked[] = []
const checks: { turn: number; name: string; pass: boolean }[] = []
async function ask(i: number): Promise<void> {
    const skill = requests[i]!
    const turn = await chat(agentId, skill.message, connectionId)
    const pass = turn.skillsRead[0] === skill.slug
    asked.push({ i, message: skill.message, wanted: skill.slug, read: turn.skillsRead, status: turn.status, tools: turn.toolNames, text: turn.text, seconds: turn.seconds })
    checks.push({ turn: i, name: skill.slug, pass })
    console.log(`[skill-choice/${PROVIDER}/${LABEL}] ${pass ? 'right' : 'WRONG'} ${skill.slug} ${turn.status} ${turn.seconds}s read=${turn.skillsRead.join(',') || 'none'}`)
}

// The first one writes the cache the others read, as in a coworker already at work.
await ask(0)
const queue = requests.map((_, i) => i).slice(1)
await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
        for (let i = queue.shift(); i !== undefined; i = queue.shift()) await ask(i)
    }),
)

const calls = await sessionCalls([agentId])
const totals = totalsOf(calls)
const file = save(runName('skill-choice'), { scenario: 'skill-choice', provider: PROVIDER, model: MODEL, label: LABEL, at: new Date().toISOString(), totals, checks, asked: asked.sort((a, b) => a.i - b.i), calls })
console.log(`[skill-choice/${PROVIDER}/${LABEL}] TOTAL ${JSON.stringify(totals)} checks ${checks.filter(check => check.pass).length}/${checks.length}`)
console.log(file)
process.exit(0)
