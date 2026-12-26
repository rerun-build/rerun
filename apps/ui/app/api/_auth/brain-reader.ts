import 'server-only'

import { BRAIN_READER_BOXES_MAX, type BrainReaderPerson } from '@rerun/contracts'
import { can, visibleSpaceIds, type UserActor } from '@/app/api/_auth/access'

// Who reads the Brain in a person's name: an admin and the organization's team read every page, anyone
// else the pages open to them or to a Box they reach.
export async function brainReaderOf(actor: UserActor): Promise<BrainReaderPerson> {
    const all = !!actor.organizationStaff || can(actor, 'boxes.manageAll')
    if (all) return { id: actor.userId, all, boxes: 'all' }
    const visible = await visibleSpaceIds(actor)
    return { id: actor.userId, all, boxes: visible === 'all' ? 'all' : [...visible].slice(0, BRAIN_READER_BOXES_MAX) }
}
