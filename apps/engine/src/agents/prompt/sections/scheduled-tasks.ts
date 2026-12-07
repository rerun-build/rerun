import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const scheduledTasksSection: PromptSection = ({ scheduleIndex }) => section('scheduled_tasks', scheduleIndex)
