import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const webhookTriggersSection: PromptSection = ({ triggerIndex }) => section('webhook_triggers', triggerIndex)
