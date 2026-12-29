import type { CoworkerLook } from '@rerun/contracts'

// The buddy alone: the picture a white label workspace gives a coworker is the hub's to set, never
// carried in from outside its organization.
export function withoutPicture(look: CoworkerLook): CoworkerLook {
    const buddy = { ...look }
    delete buddy.image
    delete buddy.upload
    return buddy
}
