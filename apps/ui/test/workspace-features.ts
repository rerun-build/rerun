import { DEFAULT_WORKSPACE_SETTINGS } from '@rerun/contracts'
import { vi } from 'vitest'

// Every test runs in a workspace no organization holds back: the guards of what an organization
// switches off stay out of the way of tests about something else, which mock the session and the
// database their own way. Its Chief of Staff is the organization's default, off: a test of an
// organization's workspace that has one says so. The tests of the guards themselves `vi.unmock` this module.
vi.mock('@/lib/workspace/features.server', () => {
    const open = async () => {}
    return {
        FeatureUnavailableError: class FeatureUnavailableError extends Error {},
        workspaceFeaturesOf: async () => DEFAULT_WORKSPACE_SETTINGS.features,
        featuresOfWorkspaceRow: async () => DEFAULT_WORKSPACE_SETTINGS.features,
        featuresForActor: async () => DEFAULT_WORKSPACE_SETTINGS.features,
        staffFeaturesOf: async () => DEFAULT_WORKSPACE_SETTINGS.features,
        turnRulesFor: async () => ({ modelChoice: true, privateSetup: false }),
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
