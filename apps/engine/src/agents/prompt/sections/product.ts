import { brandNote } from '../../../brand/brand.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

export const productSection: PromptSection = () => section('product', brandNote())
