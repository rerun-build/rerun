// The floor of a call: one "Hello" to a default coworker, and its first request split by section of
// the system prompt and by tool schema. OpenRouter only, the CLIs build their request out of sight.
import { callOf, chat, connect, LABEL, makeAgent, MODEL, runName, save, totalsOf } from './engine.js'

const connectionId = await connect('openrouter')
await makeAgent('floor', { connectionId, provider: 'openrouter', model: MODEL }, 'You are Scout, a research assistant for a small marketing agency. You find facts, check them and write short reports.')
const turn = await chat('floor', 'Hello! What can you do for me?', connectionId)

type Body = { messages: { role: string; content: unknown }[]; tools?: { function: { name: string; description?: string } }[] }
const body = turn.requests[0]!.body as Body
const textOf = (content: unknown): string =>
    typeof content === 'string' ? content : Array.isArray(content) ? content.map(p => (typeof p === 'string' ? p : ((p as { text?: string }).text ?? JSON.stringify(p)))).join('') : JSON.stringify(content)
const system = body.messages.filter(m => m.role === 'system').map(m => textOf(m.content)).join('\n\n')
const sections = [...system.matchAll(/<([a-z_]+)>\n([\s\S]*?)\n<\/\1>/g)].map(m => ({ section: m[1], chars: m[0].length })).sort((a, b) => b.chars - a.chars)
const tools = (body.tools ?? []).map(t => ({ name: t.function.name, chars: JSON.stringify(t).length })).sort((a, b) => b.chars - a.chars)
const calls = turn.requests.map(callOf)
const report = { scenario: 'floor', provider: 'openrouter', model: MODEL, label: LABEL, at: new Date().toISOString(), totals: totalsOf(calls), checks: [], firstPrompt: calls[0]?.prompt, systemChars: system.length, toolsChars: JSON.stringify(body.tools ?? []).length, toolCount: tools.length, sections, tools }
const file = save(runName('floor'), report)
console.log(JSON.stringify({ firstPrompt: report.firstPrompt, systemChars: report.systemChars, toolsChars: report.toolsChars, toolCount: report.toolCount }))
console.log('top sections', sections.slice(0, 10))
console.log('top tools', tools.slice(0, 10))
console.log(file)
process.exit(0)
