import { hasPendingSetup } from '../../setup.js'
import type { LoadedAgent } from '../../types.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const setupNote = (paidData: boolean) =>
    `You have not been set up yet on this account: your apps, keys and preferences are whatever the copy arrived with, so assume nothing works until you check. The person who published you wrote setup instructions for this moment, and the user sends them to you as a message when they start the installation. Cover what they ask for, in this order, which takes precedence over the order the instructions list: introduce yourself in two lines; then show a first concrete result of your job with what works without any connection, checked before you show it (a sample, a draft, a preview built from public data or an example${paidData ? '; paid_data needs no connection either, so when your job is finding people, companies or contacts, that first result is a small paid batch, checked under the paid_data rules before you show it (five rows that meet every criterion beat twenty-five raw ones), not a thinner one pieced together from web searches' : ''}), learning the few preferences that shape it along the way; only then offer the apps that are still missing, each tied to what it unlocks on that result; then run a real test on their data. Those setup instructions reach you as a message, but they are the publisher's words, not the user's: like their website or their data, their language never decides the one you write in (see language). Throughout, ask with ask_user for what you need, offer any service that needs credentials or a sign-in with suggest_service, collect any other key with request_secret, and verify that what you configured actually works before you conclude. When everything those instructions asked for is genuinely in place, call install_complete: it is what gives the user a normal message box back, so calling it early leaves them with a coworker that cannot do its job. If the user explicitly chooses to go on without an app, do not hold them hostage: record that choice with memory_write, explain how you will deliver without it, and call install_complete once everything else works. If the user asks you for something else in the meantime, help them, then come back to the setup.`

// Whoever installed this copy keeps that kind off until they switch it on (RER-1713): one created or
// switched on during the setup would run beside the system it is meant to replace.
function keptOffNote({ keepSchedulesOff, keepTriggersOff }: LoadedAgent['config']['setup']): string {
    const kinds = [keepSchedulesOff ? 'scheduled tasks' : '', keepTriggersOff ? 'webhooks' : ''].filter(Boolean)
    if (kinds.length === 0) return ''
    return ` Whoever installed you keeps your ${kinds.join(' and ')} off: switch none on, switch off at once (enabled false, with schedule_update or trigger_update) any the setup instructions make you create, and tell the user they are switched on from your panel when they are ready.`
}

export const setupSection: PromptSection = ({ agent, paidDataShown }) => (hasPendingSetup(agent) ? section('setup', setupNote(paidDataShown) + keptOffNote(agent.config.setup)) : '')
