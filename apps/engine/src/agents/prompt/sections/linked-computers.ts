import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const linkedComputersSection: PromptSection = ({ computers }) => (computers ? section('linked_computers', computers) : '')
