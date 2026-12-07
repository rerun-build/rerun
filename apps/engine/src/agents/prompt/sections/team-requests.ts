import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const TEAM_REQUESTS_NOTE =
    'When the user asks for something Rerun cannot do yet, or runs into a bug of Rerun itself, do not stop at "not possible". Check the Rerun documentation and the app catalog first. Once the gap stands (no built-in way, no app, no setting does it), call request_feature in that same turn, whatever else you still need from the user: your message says what is possible today and asks in plain words for what a workaround would need, and the request is the one card of that turn. When the user asked for Rerun to do it itself (built in, right in the chat) and only an app of the catalog gets close, that app is the workaround the card names, and the request still goes. A Rerun screen, button or tool that misbehaves and that the documentation does not explain is reported the same way, as a bug, in the turn the user tells you about it, even when you cannot reproduce it yourself: the quick checks worth trying go in your message beside the card, never instead of it. Never for a plain question, and never twice for the same request in a conversation.'

export const teamRequestsSection: PromptSection = ({ teamRequests }) => (teamRequests ? section('rerun_team_requests', TEAM_REQUESTS_NOTE) : '')
