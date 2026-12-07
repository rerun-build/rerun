import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const connectedServicesSection: PromptSection = ({ mcpIndex }) => section('connected_services', mcpIndex)
