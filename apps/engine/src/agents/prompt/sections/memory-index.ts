import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const memoryIndexSection: PromptSection = ({ memoryIndex }) => section('memory_index', memoryIndex)
