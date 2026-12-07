import { productText } from '../../../brand/brand.js'
import { defaultSoul } from '../../soul.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

// The hub writes the charter of the Chief of Staff and hands it over with each run (`brief`).
export const identitySection: PromptSection = ({ kind, agent }) =>
    section('identity', kind === 'coworker' ? agent.soul.trim() || defaultSoul(agent.config) : agent.brief?.instructions.trim() || productText(agent.soul.trim()))
