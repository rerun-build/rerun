// Builds the fixture of `src/runtime/compaction/estimate.calibration.test.ts` from the requests a
// session kept (KEEP_BODIES=1): for each model, the conversation of its longest request once, and a
// sample of requests as a prefix of it, each with the prompt tokens the provider counted.
// Usage: npx tsx bench/tokens/calibration.ts bodies-<run>.json [bodies-<run>.json…]
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'fflate'
import type { ModelMessage } from 'ai'
import { OUT } from './engine.js'

type ChatPart = { type: string; text?: string }
type ChatMessage = { role: string; content: string | ChatPart[] | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string; reasoning?: string }
type Body = { messages: ChatMessage[]; tools?: { function: { name: string; description?: string; parameters?: unknown } }[] }
type Kept = { model: string; requests: { body: Body; usage?: { prompt_tokens?: number } }[] }

// The fixture goes to a public repository: no path of the machine the bench ran on, and no address a
// model made up that could belong to someone. Same lengths, so the counts hold.
const scrub = (text: string): string =>
    text.replace(/\/(?:var\/folders|private\/var|tmp)\/[^\s"'`]*/g, path => '/data'.padEnd(path.length, 'x')).replace(/[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/g, email => `${'lead'.padEnd(Math.max(4, email.length - 12), 'x')}@example.com`)

const textOf = (content: ChatMessage['content']): string => scrub(typeof content === 'string' ? content : (content ?? []).map(part => part.text ?? '').join(''))

// The chat format back into the messages the engine holds before it sends them.
function modelMessageOf(message: ChatMessage, toolNames: Map<string, string>): ModelMessage {
    if (message.role === 'user') return { role: 'user', content: [{ type: 'text', text: textOf(message.content) }] }
    if (message.role === 'tool') {
        const toolCallId = message.tool_call_id ?? ''
        return { role: 'tool', content: [{ type: 'tool-result', toolCallId, toolName: toolNames.get(toolCallId) ?? 'tool', output: { type: 'text', value: textOf(message.content) } }] }
    }
    const text = textOf(message.content)
    const calls = (message.tool_calls ?? []).map(call => {
        toolNames.set(call.id, call.function.name)
        return { type: 'tool-call' as const, toolCallId: call.id, toolName: call.function.name, input: JSON.parse(scrub(call.function.arguments || '{}')) as unknown }
    })
    return { role: 'assistant', content: [...(message.reasoning ? [{ type: 'reasoning' as const, text: message.reasoning }] : []), ...(text ? [{ type: 'text' as const, text }] : []), ...calls] }
}

const SAMPLES_PER_MODEL = 8

const fixture = process.argv.slice(2).map(file => {
    const kept = JSON.parse(readFileSync(resolve(OUT, file), 'utf8')) as Kept
    // The run's own calls: the curator and the summaries send another system prompt.
    const turns = kept.requests.filter(r => r.usage?.prompt_tokens && r.body.tools?.length)
    const longest = turns.reduce((a, b) => (b.body.messages.length > a.body.messages.length ? b : a))
    const toolNames = new Map<string, string>()
    const conversation = longest.body.messages.filter(m => m.role !== 'system').map(m => modelMessageOf(m, toolNames))
    const systems: string[] = []
    const step = Math.max(1, Math.floor(turns.length / SAMPLES_PER_MODEL))
    const samples = turns.filter((_, i) => i % step === 0 || turns[i] === longest).map(request => {
        const system = request.body.messages.filter(m => m.role === 'system').map(m => textOf(m.content)).join('\n\n')
        if (!systems.includes(system)) systems.push(system)
        const tools = request.body.tools ?? []
        return {
            messageCount: request.body.messages.filter(m => m.role !== 'system').length,
            system: systems.indexOf(system),
            toolChars: tools.reduce((sum, t) => sum + JSON.stringify({ name: t.function.name, description: t.function.description, parameters: t.function.parameters }).length, 0),
            promptTokens: request.usage!.prompt_tokens!,
        }
    })
    return { model: kept.model, systems, conversation, samples }
})

const target = resolve(import.meta.dirname, '../../src/runtime/compaction/__fixtures__/calibration.json.gz')
const zipped = gzipSync(new TextEncoder().encode(JSON.stringify(fixture)), { level: 9 })
writeFileSync(target, zipped)
console.log(`${target}: ${fixture.map(f => `${f.model} ${f.samples.length} samples`).join(', ')}, ${Math.round(zipped.length / 1024)} KB`)
