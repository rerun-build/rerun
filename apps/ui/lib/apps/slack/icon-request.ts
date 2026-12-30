import { triggerTask } from '@rerun/cloud/tasks'
import type { slackIconTask } from '@/trigger/slack-pro-icon'

export type SlackIconPayload = { connectionId: string }

// Asks the background task to draw the coworker's buddy as its Slack icon. By id and a type only:
// importing the task itself would pull react-dom/server and sharp into the Next bundle, which is why a
// self-hosted install, whose tasks run in that bundle, has none. Fire and forget: a coworker without
// its face in Slack still works.
export async function requestSlackIcon(connectionId: string): Promise<void> {
    try {
        await triggerTask<typeof slackIconTask>('slack-pro-icon', { connectionId })
    } catch (err) {
        console.error('[apps:slack] could not schedule the icon', err)
    }
}
