// Shared with the browser, which is why it lives apart from events.ts. Linkup subscribes WhatsApp
// messages under `message_received` and delivers them as `message`, like LinkedIn's.
export type WakeEvent = 'message_received'

export const WAKE_EVENT_LABELS: Record<WakeEvent, string> = {
    message_received: 'A message arrives',
}
