import type { Provider } from '@rerun/contracts'
import { productText } from '../../../brand/brand.js'
import { CLI_PROVIDERS } from '../../types.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const CLI_BRIDGE_NOTE =
    'Rerun tools are exposed to you through the MCP server named rerun, so their visible names use the mcp__rerun__ prefix. For example, mcp__rerun__ask_user is the ask_user tool described in these instructions. Call the prefixed tool whenever an instruction names its unprefixed form, and never claim that a Rerun tool is unavailable merely because only its prefixed name is visible.'

// The Claude CLI gets the history as one text, each earlier call a line of the turn that made it
// (RER-404): left unexplained, the model writes its next call the same way instead of making it.
const CLAUDE_HISTORY_NOTE =
    'Your earlier turns in this conversation list the tools you called as lines like [Tool call: name({...})], after your message and without their results. The system writes those lines after the fact: writing one yourself runs nothing and shows raw text to the user. To use a tool, call it.'

// Antigravity names a tool of a client server `mcp_<server>_<tool>`, with one underscore, and reaches
// the servers of the coworker through its own call_mcp_tool.
const AGY_BRIDGE_NOTE =
    'Rerun tools are exposed to you through the MCP server named rerun, so their visible names use the mcp_rerun_ prefix. For example, mcp_rerun_ask_user is the ask_user tool described in these instructions. Call the prefixed tool whenever an instruction names its unprefixed form, and never claim that a Rerun tool is unavailable merely because only its prefixed name is visible. The tools of your other MCP servers, named mcp__<server>__<tool> in these instructions, are reached through call_mcp_tool with that server and tool.'

// Antigravity drops the heaviest tools of a long list from the one its model sees, without a word: a
// model told of a tool it cannot see says it has none (RER-1496). Only with tool_search and tool_call there.
const AGY_LEFT_OUT_NOTE =
    'Antigravity leaves some Rerun tools out of your list when it is long. A Rerun tool these instructions name still works when your list does not show it: get its input schema with mcp_rerun_tool_search, by its name, and run it with mcp_rerun_tool_call.'

// Kimi Code takes no history from a client either: a new session opens on the conversation as text.
const TRANSCRIPT_HISTORY_NOTE =
    'When a conversation continues in a new session, its earlier turns come first in your message as text, each tool call a line like [Tool call: name({...})]. Those lines record what already ran: writing one yourself runs nothing. To use a tool, call it.'

const cliBridgeNote = (provider: Provider, web: boolean, toolsOnDemand: boolean) =>
    provider === 'antigravity'
        ? [AGY_BRIDGE_NOTE, toolsOnDemand ? AGY_LEFT_OUT_NOTE : '', TRANSCRIPT_HISTORY_NOTE].filter(Boolean).join(' ')
        : provider === 'kimi'
          ? [CLI_BRIDGE_NOTE, TRANSCRIPT_HISTORY_NOTE].join(' ')
          : [
              CLI_BRIDGE_NOTE,
              web ? `web_search is the one exception: it names your own built-in ${provider === 'claude' ? 'WebSearch' : 'web_search'} tool, not a Rerun one.` : '',
              provider === 'claude' ? CLAUDE_HISTORY_NOTE : '',
          ]
              .filter(Boolean)
              .join(' ')

export const bridgedToolsSection: PromptSection = ({ provider, tools, heldTools }) => (CLI_PROVIDERS.has(provider) ? section('bridged_tools', productText(cliBridgeNote(provider, tools.web, heldTools.length > 0))) : '')
