import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const companyBrainSection: PromptSection = ({ brain }) => section('company_brain', brain)
