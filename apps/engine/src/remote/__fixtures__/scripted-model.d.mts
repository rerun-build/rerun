export type ScriptedMessage = { role: string; content: unknown; [field: string]: unknown }

export type ScriptedRequest = { messages: ScriptedMessage[]; tools: string[]; last: ScriptedMessage | undefined; lastText: string }

export type ScriptedAnswer = {
    text?: string
    toolCalls?: Array<{ name: string; arguments?: Record<string, unknown> }>
    pace?: { words: number; everyMs: number }
}

export type ScriptedModel = {
    url: string
    calls: Array<{ messages: ScriptedMessage[]; tools: string[] }>
    close: () => Promise<void>
}

export function startScriptedModel(script: (request: ScriptedRequest) => ScriptedAnswer | undefined | Promise<ScriptedAnswer | undefined>): Promise<ScriptedModel>

export function computerCommandScript(options: { computer: string; command: string; reason?: string }): (request: ScriptedRequest) => ScriptedAnswer
