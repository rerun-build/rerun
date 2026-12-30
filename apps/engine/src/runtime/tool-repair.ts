import { numbersFromText } from '@rerun/contracts'
import { InvalidToolInputError, NoSuchToolError, TypeValidationError, type ToolCallRepairFunction, type ToolSet } from 'ai'
import { z } from 'zod'
import { canonicalBridgeName } from '../tools/builtin/hitl.js'

// Many OpenAI-compatible models serialise an omitted optional field as an explicit `null`, which
// every `.optional()` schema rejects. Dropping those keys turns the rejected call into the call the
// model meant to make, without a repair round-trip to the model.
function stripNullProperties(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stripNullProperties)
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>)
                .filter(([, item]) => item !== null)
                .map(([key, item]) => [key, stripNullProperties(item)]),
        )
    }
    return value
}

export function repairNullToolInput(inputText: string): string | null {
    let parsed: unknown
    try {
        parsed = JSON.parse(inputText)
    } catch {
        return null
    }
    const repaired = JSON.stringify(stripNullProperties(parsed))
    return repaired === JSON.stringify(parsed) ? null : repaired
}

// `refused` is the error of the schema that turned `value` down.
export function repairRefusedInput(value: unknown, refused: unknown): string | null {
    const withNumbers = refused instanceof z.core.$ZodError ? numbersFromText(value, refused.issues) : null
    const input = JSON.stringify(withNumbers ?? value)
    return repairNullToolInput(input) ?? (withNumbers === null ? null : input)
}

// `mcp__<server>__<tool>` as `<server>_<tool>`, the server ending at the first `__` after it.
function connectorToolName(toolName: string): string | null {
    if (!toolName.startsWith('mcp__') || /[\n\r\u2028\u2029]/.test(toolName)) return null
    const split = toolName.indexOf('__', 6)
    if (split < 0 || split + 2 >= toolName.length) return null
    return `${toolName.slice(5, split)}_${toolName.slice(split + 2)}`
}

// A conversation that ran on Claude or Codex holds their names for the same tools
// (`mcp__rerun__schedule_list`, `mcp__github__pull_request_read`), and a model taking over the
// conversation in Rerun's own loop sometimes copies them.
export function loopToolNameFor(toolName: string, tools: Record<string, unknown>): string | null {
    const bridged = canonicalBridgeName(toolName)
    const candidates = [bridged, connectorToolName(toolName)]
    return candidates.find(name => name && name !== toolName && name in tools) ?? null
}

export const repairToolCall: ToolCallRepairFunction<ToolSet> = async ({ toolCall, tools, error }) => {
    if (NoSuchToolError.isInstance(error)) {
        const toolName = loopToolNameFor(toolCall.toolName, tools)
        return toolName ? { ...toolCall, toolName, input: repairNullToolInput(toolCall.input) ?? toolCall.input } : null
    }
    if (!InvalidToolInputError.isInstance(error)) return null
    const input = TypeValidationError.isInstance(error.cause) ? repairRefusedInput(error.cause.value, error.cause.cause) : repairNullToolInput(toolCall.input)
    return input === null ? null : { ...toolCall, input }
}
