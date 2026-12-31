import { AGENT_TOOL_DEFS } from './agent-tools'
import { CONVERSATION_TOOL_DEFS } from './conversation-tools'
import { EMAIL_TOOL_DEFS } from './email-tools'
import { KNOWLEDGE_TOOL_DEFS } from './knowledge-tools'
import { LIBRARY_TOOL_DEFS } from './library-tools'
import { PUBLISH_TOOL_DEFS } from './publish-tools'
import { SHARE_TOOL_DEFS } from './share-tools'
import { VAULT_TOOL_DEFS } from './vault-tools'

// Static MCP tool definitions advertised by the Rerun account server for `tools/list`.
// Pure data (no server deps) so the route can serve them without importing the service layer.
//
// Audience: an AI coding agent (Claude Code and friends) configuring a Rerun account from
// outside the app. The surface covers shaping an agent — prompt, skills, scheduled tasks,
// webhook triggers, connectors, private database — and checking what it did: send_message and
// the run tools exist so an agent can be tested without first inventing a routine for it.
//
// Descriptions are the only documentation the calling model gets, so anything surprising
// (what a field really promises, what a call leaves behind) belongs here rather than in a
// comment it will never read.

// The other families are declared next door: same server, same key, and this file was already long
// enough.
export const ACCOUNT_TOOL_DEFS = [...AGENT_TOOL_DEFS, ...KNOWLEDGE_TOOL_DEFS, ...CONVERSATION_TOOL_DEFS, ...EMAIL_TOOL_DEFS, ...PUBLISH_TOOL_DEFS, ...LIBRARY_TOOL_DEFS, ...VAULT_TOOL_DEFS, ...SHARE_TOOL_DEFS]

export const ACCOUNT_TOOL_NAMES = ACCOUNT_TOOL_DEFS.map(t => t.name)

// What only a workspace's own API key opens: a voice call talks on with a token tied to that key.
export const API_KEY_ONLY_TOOLS: ReadonlySet<string> = new Set(['start_call'])
