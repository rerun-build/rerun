import { isRecord } from '@rerun/contracts'
import { asBoolean, asNumber, asRecordList, asStringList, asStringOrEmpty, requireString } from '@/lib/mcp/args'

// The managed providers read their arguments by key; the parsing itself is the MCP servers' own.

export function str(args: Record<string, unknown>, key: string): string | undefined {
    return asStringOrEmpty(args[key])
}

export function requireStr(args: Record<string, unknown>, key: string): string {
    return requireString(args[key], key)
}

export function strList(args: Record<string, unknown>, key: string): string[] | undefined {
    return asStringList(args[key])
}

export function num(args: Record<string, unknown>, key: string): number | undefined {
    return asNumber(args[key])
}

export function bool(args: Record<string, unknown>, key: string): boolean | undefined {
    return asBoolean(args[key])
}

export function obj(args: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
    const v = args[key]
    return isRecord(v) ? v : undefined
}

export function objList(args: Record<string, unknown>, key: string): Record<string, unknown>[] | undefined {
    return asRecordList(args[key])
}
