import { FULL_ACCESS } from '@rerun/contracts'
import { vi } from 'vitest'

// Every test runs in a workspace no organization holds back: the guards of what an organization
// switches off stay out of the way of tests about something else, which mock the session and the
// database their own way. The tests of the guards themselves `vi.unmock` this module.
vi.mock('@/lib/workspace/features.server', () => {
    const open = async () => {}
    return {
        FeatureUnavailableError: class FeatureUnavailableError extends Error {},
        workspaceFeaturesOf: async () => FULL_ACCESS,
        featuresForActor: async () => FULL_ACCESS,
        turnRulesFor: async () => ({ modelChoice: true, privateSetup: false }),
        isOrganizationStaff: () => false,
        assertActorNeeds: open,
        assertActorFeature: open,
        assertActorCoworkerConfig: open,
        assertToolAllowed: open,
        assertContextNeeds: open,
        assertContextFeature: open,
        requireContextWith: open,
        requireFeatureContext: open,
        requireCoworkerConfigContext: open,
    }
})
