import { jsonSchema, tool, type LanguageModelMiddleware, type Tool } from 'ai'
import { z } from 'zod'
import { isRecord } from '@rerun/contracts'
import { decodeJsonString, parseJsonOr } from '../lib/json.js'
import { loopToolNameFor } from '../runtime/tool-repair.js'
import { canonicalBridgeName } from './builtin/hitl.js'

// A run that holds tools back sends the model one fixed list of tools, so that nothing a search
// finds moves the start of the prompt the provider caches. The model runs a held-back tool through
// a call tool (`mcp_call` for the tools of its MCP servers), and this is the only place that knows
// it: on the way in the call is renamed to the tool it names, so the loop, the stored conversation,
// the app and the statistics all see `linear_list_issues`; on the way out the conversation is put
// back the way the model wrote it.

// A CLI names the engine's tools after the bridge that serves them (`mcp__rerun__tool_call`): a call
// is read under its bare name, and renamed with the prefix it came with.

// The tools one call tool runs. `listed`: tools of the list it also runs on the bridge of a CLI, which
// may not show them to its model (RER-1496). Their calls are renamed on the way in only: the model
// called them directly too, and a conversation keeps each call the way it was made.
export type HeldWire = { callTool: string; names: readonly string[]; listed?: readonly string[] }

type StreamPart = { type: string; id?: string; toolCallId?: string; toolName?: string; input?: string }

// What a CLI puts before the name of a bridged tool, empty for a model of the engine's own loop.
function bridgePrefixOf(toolName: string): string {
    return toolName.slice(0, toolName.length - canonicalBridgeName(toolName).length)
}

type HeldCall = { toolName: string; args: Record<string, unknown> }

// Arguments come in the `arguments` object, sometimes as its JSON text, sometimes laid beside `tool`
// next to an empty `arguments`, which the schema makes the model write.
function argumentsOf(call: Record<string, unknown>): Record<string, unknown> {
    const { tool: _tool, arguments: given, ...beside } = call
    const decoded = decodeJsonString(given)
    return isRecord(decoded) && (Object.keys(decoded).length > 0 || Object.keys(beside).length === 0) ? decoded : beside
}

function heldCallOf(input: unknown, held: Record<string, true>): HeldCall | null {
    if (!isRecord(input) || typeof input.tool !== 'string') return null
    const asked = input.tool.trim()
    const toolName = Object.hasOwn(held, asked) ? asked : loopToolNameFor(asked, held)
    return toolName && Object.hasOwn(held, toolName) ? { toolName, args: argumentsOf(input) } : null
}

export function parsedInput(input: string | undefined): unknown {
    return parseJsonOr(input ?? '', null)
}

export function heldCallMiddleware(wires: HeldWire[]): LanguageModelMiddleware {
    const heldBy: Record<string, Record<string, true>> = Object.fromEntries(wires.map(wire => [wire.callTool, Object.fromEntries([...wire.names, ...(wire.listed ?? [])].map(name => [name, true as const]))]))
    const callToolBy: Record<string, string> = Object.fromEntries(wires.flatMap(wire => wire.names.map(name => [name, wire.callTool])))
    const callToolOf = (toolName: string): string | undefined => (Object.hasOwn(callToolBy, toolName) ? callToolBy[toolName] : undefined)
    const heldOf = (toolName: string | undefined): Record<string, true> | undefined => (toolName !== undefined && Object.hasOwn(heldBy, toolName) ? heldBy[toolName] : undefined)

    return {
        specificationVersion: 'v3',
        transformParams: async ({ params }) => ({
            ...params,
            prompt: params.prompt.map(message => {
                if (message.role === 'assistant') {
                    return {
                        ...message,
                        content: message.content.map(part => {
                            if (part.type !== 'tool-call' && part.type !== 'tool-result') return part
                            const heldName = canonicalBridgeName(part.toolName)
                            const callTool = callToolOf(heldName)
                            if (!callTool) return part
                            const toolName = bridgePrefixOf(part.toolName) + callTool
                            return part.type === 'tool-call' ? { ...part, toolName, input: { tool: heldName, arguments: part.input } } : { ...part, toolName }
                        }),
                    }
                }
                if (message.role !== 'tool') return message
                return {
                    ...message,
                    content: message.content.map(part => {
                        if (part.type !== 'tool-result') return part
                        const callTool = callToolOf(canonicalBridgeName(part.toolName))
                        return callTool ? { ...part, toolName: bridgePrefixOf(part.toolName) + callTool } : part
                    }),
                }
            }),
        }),
        async wrapStream({ doStream }) {
            const result = await doStream()
            // The tool a call runs is only known once its input is whole, so its input is not streamed.
            const unstreamed = new Set<string>()
            // A CLI runs the call itself and streams its result back under the name of the call tool.
            const renamed = new Map<string, string>()
            return {
                ...result,
                stream: result.stream.pipeThrough(
                    new TransformStream<StreamPart, StreamPart>({
                        transform(part, controller) {
                            const bareName = part.toolName === undefined ? undefined : canonicalBridgeName(part.toolName)
                            if (part.type === 'tool-input-start' && heldOf(bareName) && part.id) {
                                unstreamed.add(part.id)
                                return
                            }
                            if ((part.type === 'tool-input-delta' || part.type === 'tool-input-end') && part.id && unstreamed.has(part.id)) return
                            if (part.type === 'tool-result' && part.toolCallId && renamed.has(part.toolCallId)) {
                                controller.enqueue({ ...part, toolName: renamed.get(part.toolCallId) })
                                return
                            }
                            const held = part.type === 'tool-call' ? heldOf(bareName) : undefined
                            const call = held ? heldCallOf(parsedInput(part.input), held) : null
                            if (!call) {
                                controller.enqueue(part)
                                return
                            }
                            const toolName = bridgePrefixOf(part.toolName ?? '') + call.toolName
                            if (part.toolCallId) renamed.set(part.toolCallId, toolName)
                            controller.enqueue({ ...part, toolName, input: JSON.stringify(call.args) })
                        },
                    }) as TransformStream,
                ),
            }
        },
    }
}

// Only checks the name: arguments of any shape still get the answer that the tool does not exist.
const heldCallInput = z.looseObject({ tool: z.string() })

// Only reached by a call the middleware could not hand to a tool: the name is not one of the agent's.
// The names it runs are listed in the prompt, not in the schema: an enum rode along on every step.
export function heldCallTool({ description, nameDescription, notFound }: { description: string; nameDescription: string; notFound: (asked: string) => string }): Tool {
    return tool({
        description,
        // The model is sent this JSON schema, not zod's: the AI SDK would close `arguments` (`additionalProperties: false`), leaving `{}` as its only valid value.
        inputSchema: jsonSchema<{ tool: string; arguments?: Record<string, unknown> }>(
            {
                type: 'object',
                properties: {
                    tool: { type: 'string', description: nameDescription },
                    arguments: { type: 'object', additionalProperties: true, description: "The tool's arguments, following its input schema: {} when it takes none." },
                },
                // Optional, `arguments` is lost on a provider whose grammar writes keys in alphabetical order:
                // once the model has written `tool`, the object can only close (Sail Research, RER-852).
                required: ['tool', 'arguments'],
                additionalProperties: false,
            },
            {
                validate: async value => {
                    const parsed = await heldCallInput.safeParseAsync(value)
                    return parsed.success ? { success: true, value: parsed.data } : { success: false, error: parsed.error }
                },
            },
        ),
        execute: async ({ tool: asked }) => ({ error: notFound(asked) }),
    })
}
