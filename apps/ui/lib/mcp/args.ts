import { isRecord } from '@rerun/contracts'
import { z } from 'zod'

// Argument coercion for the MCP servers. A tool call arrives as whatever JSON the calling model
// decided to send, so every handler reads its arguments through these rather than trusting the
// shape. Errors are written for that model to read and correct itself.

const missingArgument = (field: string) => `Missing required argument: ${field}`

export function requireString(v: unknown, field: string): string {
    if (typeof v !== 'string' || !v) throw new Error(missingArgument(field))
    return v
}

export function asString(v: unknown): string | undefined {
    return typeof v === 'string' && v ? v : undefined
}

// For an argument where an empty string means something, such as a value to clear.
export function asStringOrEmpty(v: unknown): string | undefined {
    return typeof v === 'string' ? v : undefined
}

export function asNumber(v: unknown): number | undefined {
    return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

export function asBoolean(v: unknown): boolean | undefined {
    return typeof v === 'boolean' ? v : undefined
}

export function asStringArray(v: unknown): string[] {
    return Array.isArray(v) ? v.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0) : []
}

// Unlike asStringArray, tells a missing list (undefined) from an empty one, and keeps empty strings.
export function asStringList(v: unknown): string[] | undefined {
    return Array.isArray(v) ? v.filter((entry): entry is string => typeof entry === 'string') : undefined
}

// A list a model may also send as one comma-separated string.
export function asCsvList(v: unknown): string[] | undefined {
    return typeof v === 'string' ? v.split(',') : asStringList(v)
}

export function asRecordList(v: unknown): Record<string, unknown>[] | undefined {
    return Array.isArray(v) ? v.filter(isRecord) : undefined
}

export function asBooleanRecord(v: unknown): Record<string, boolean> | undefined {
    if (!v || typeof v !== 'object') return undefined
    const out: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(v as Record<string, unknown>)) if (typeof value === 'boolean') out[key] = value
    return Object.keys(out).length > 0 ? out : undefined
}

export function clamp(value: number | undefined, fallback: number, max: number): number {
    if (value === undefined) return fallback
    return Math.min(Math.max(Math.trunc(value), 1), max)
}

export function requireConfirmation(args: Record<string, unknown>, what: string): void {
    if (args.confirm !== true) throw new Error(`This deletes ${what} for good. Call again with confirm: true once the account owner has agreed.`)
}

// Same reflex as requireConfirmation, for a call that gives something away rather than destroying
// it: sending the agent alone needs no ceremony, sending someone's memories out of the workspace
// does.
export function requireAgreement(args: Record<string, unknown>, what: string): void {
    if (args.confirm !== true) {
        throw new Error(`This sends ${what} out of the workspace, readable by anyone holding the link. Call again with confirm: true once the account owner has agreed.`)
    }
}

// Zod readers of a tool call's arguments, built on the parsers above so a schema reads an argument the
// way a handler reading it by hand did: a required string is refused with requireString's message, an
// optional one is coerced (what the parser cannot read is absent), and `read` hands the value to a
// reader of its own, whose Error becomes the refusal.
export const mcpArg = {
    required: (field: string) => z.string(missingArgument(field)).min(1, missingArgument(field)),
    string: () => z.unknown().transform(v => asString(v)),
    stringOrEmpty: () => z.unknown().transform(v => asStringOrEmpty(v)),
    number: () => z.unknown().transform(v => asNumber(v)),
    boolean: () => z.unknown().transform(v => asBoolean(v)),
    stringArray: () => z.unknown().transform(v => asStringArray(v)),
    clamped: (fallback: number, max: number) => z.unknown().transform(v => clamp(asNumber(v), fallback, max)),
    read: <T>(reader: (value: unknown) => T) =>
        z.unknown().transform((v, ctx) => {
            try {
                return reader(v)
            } catch (err) {
                ctx.addIssue({ code: 'custom', message: err instanceof Error ? err.message : String(err) })
                return z.NEVER
            }
        }),
}

// The arguments of a tool call read through its schema. Every key of the schema is read, present or
// not, and the first refusal in the order of those keys is thrown as the Error the calling model reads.
export function parseArgs<Schema extends z.ZodObject>(schema: Schema, args: Record<string, unknown>): z.output<Schema> {
    const everyKey = Object.fromEntries(Object.keys(schema.shape).map(key => [key, args[key]]))
    const parsed = schema.safeParse({ ...args, ...everyKey })
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Invalid arguments.')
    return parsed.data
}
