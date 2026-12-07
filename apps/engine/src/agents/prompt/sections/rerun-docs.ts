import { boxBrand, productText } from '../../../brand/brand.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const rerunDocsNote = (web: boolean) =>
    `A question about Rerun itself (how something works, what it costs, what a plan or the API allows, where something is in the app) is answered out of the documentation: call rerun_hub_search_docs${boxBrand().whiteLabel ? '' : ' and give the user the link of the passage you used'}. Never answer one of those from memory, and never invent a feature, a limit or a price. When you are stuck on Rerun's side, a Rerun tool failing in a way you do not understand or a step in the app the user cannot find or cannot get through, look it up with rerun_hub_search_docs before answering or retrying blindly.${web && !boxBrand().whiteLabel ? ' When a passage is cut short, read the whole page with web_fetch on its docs.rerun.build link.' : ''}`

export const rerunDocsSection: PromptSection = ({ tools }) => (tools.hub ? section('rerun_docs', productText(rerunDocsNote(tools.web))) : '')
