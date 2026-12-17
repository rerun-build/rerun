import type { ToolSet } from 'ai'
import { geminiCompatibleSchema } from '../agents/google-tool-schema.js'
import type { ScreenshotLookup } from '../agents/cli-mcp-config.js'
import { ACP_WAIT_TOOL, serveAcpBridge, type AcpBridge } from './acp-bridge.js'

export { charsWithinBytes } from './acp-bridge.js'

// Rerun's tools as Antigravity reaches them: MCP over loopback HTTP is the only transport `agy` takes
// from a client. Two limits of `agy` shape it:
// - a call is cut at 180 s whatever the server says, so a longer one answers at 165 s with an id and
//   goes on; `tool_result_wait` waits for it, as long as the run lasts;
// - a result past 10 KiB, or an image, is saved to a file instead of being read: the text is cut
//   below that here and saved whole in the workspace, for `tool_result_read` to read on.
export const AGY_TOOL_ANSWER_MS = 165_000
export const AGY_RESULT_MAX_BYTES = 9_000
export const AGY_WAIT_TOOL = ACP_WAIT_TOOL
export const AGY_WAIT_MS = 150_000

export type AgyBridge = AcpBridge

type AgyBridgeOptions = { agentId: string; screenshots?: ScreenshotLookup; signal?: AbortSignal; answerMs?: number; waitMs?: number }

export function serveAgyBridge(tools: ToolSet, { answerMs = AGY_TOOL_ANSWER_MS, waitMs = AGY_WAIT_MS, ...options }: AgyBridgeOptions): Promise<AgyBridge> {
    return serveAcpBridge(tools, { ...options, answerMs, waitMs, resultMaxBytes: AGY_RESULT_MAX_BYTES, listedSchema: geminiCompatibleSchema, label: 'Antigravity' })
}
