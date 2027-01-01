import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const taughtTasksSection: PromptSection = ({ taughtTaskIndex }) => section('taught_tasks', taughtTaskIndex)
