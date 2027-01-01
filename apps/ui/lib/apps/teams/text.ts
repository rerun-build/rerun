import { stripControlSentinels } from '@/lib/markdown-line'
import { splitForSlack } from '../slack/mrkdwn'

// Teams takes about 100 KB per message; well under it, a long answer still reads as a few messages.
const CHUNK_MAX = 12_000

export function teamsMessages(markdown: string): string[] {
    return splitForSlack(stripControlSentinels(markdown).trim(), CHUNK_MAX)
}
