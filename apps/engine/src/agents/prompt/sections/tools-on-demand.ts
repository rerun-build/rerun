import { toolsOnDemandNote } from '../../../tools/tool-search.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// Only changes with the agent's configuration, so it sits in the stable block.
export const toolsOnDemandSection: PromptSection = ({ heldTools }) => section('tools_on_demand', toolsOnDemandNote(heldTools))
