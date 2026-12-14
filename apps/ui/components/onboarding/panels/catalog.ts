import type { ConnectorCatalog } from '@rerun/ui/new-agent'
import { WORK_TOOLS } from '@/lib/onboarding/work-tools'

// The apps the panels draw are the tools the sign-up asks about. A logo is only drawn from an
// absolute address, which the server does not know.
let catalog: ConnectorCatalog | null = null

export function panelCatalog(): ConnectorCatalog {
    catalog ??= new Map(WORK_TOOLS.map(({ slug, name, file, category }) => [slug, { slug, name, icon: `${window.location.origin}/services/${file}`, category }]))
    return catalog
}
