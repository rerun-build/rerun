import { Linking } from 'react-native'

import { openStoreListing } from './store-listing'

const mockPlatform = { current: 'ios' as 'ios' | 'android' }
jest.mock('@/lib/client-platform', () => ({
    get clientPlatform() {
        return mockPlatform.current
    },
}))

const mockStoreEnvironment = jest.fn()
jest.mock('expo-application', () => ({ getAppleStoreEnvironmentAsync: () => mockStoreEnvironment() }))

const APP_STORE = 'https://apps.apple.com/app/id6825274993'
const TESTFLIGHT = 'https://testflight.apple.com/join/EtjQEdUu'

describe('openStoreListing', () => {
    const openURL = jest.spyOn(Linking, 'openURL')
    const timeZone = jest.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    const zoned = (zone: string) => ({ timeZone: zone }) as Intl.ResolvedDateTimeFormatOptions

    beforeEach(() => {
        openURL.mockReset().mockResolvedValue(undefined)
        mockStoreEnvironment.mockReset().mockResolvedValue(null)
    })

    it('opens the App Store for an App Store install, even in the EU', async () => {
        mockPlatform.current = 'ios'
        mockStoreEnvironment.mockResolvedValue('production')
        timeZone.mockReturnValue(zoned('Europe/Paris'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([[APP_STORE]])
    })

    it('opens TestFlight for a TestFlight install, even outside the EU', async () => {
        mockPlatform.current = 'ios'
        mockStoreEnvironment.mockResolvedValue('sandbox')
        timeZone.mockReturnValue(zoned('America/New_York'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([[TESTFLIGHT]])
    })

    it('falls back on the time zone when the native call is missing', async () => {
        mockPlatform.current = 'ios'
        mockStoreEnvironment.mockRejectedValue(new Error('getStoreEnvironmentAsync is not available'))
        timeZone.mockReturnValue(zoned('Europe/Paris'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([[TESTFLIGHT]])
    })

    it('guesses the App Store from a time zone outside the EU', async () => {
        mockPlatform.current = 'ios'
        timeZone.mockReturnValue(zoned('America/New_York'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([[APP_STORE]])
    })

    it('guesses TestFlight from a time zone where the App Store does not list the app', async () => {
        mockPlatform.current = 'ios'
        timeZone.mockReturnValue(zoned('Europe/Paris'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([[TESTFLIGHT]])
    })

    it('opens the Play Store app on Android', async () => {
        mockPlatform.current = 'android'
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([['market://details?id=build.rerun.app']])
    })

    it('falls back on the Play Store website when no app opens market links', async () => {
        mockPlatform.current = 'android'
        openURL.mockRejectedValueOnce(new Error('No Activity found to handle Intent'))
        await openStoreListing()
        expect(openURL.mock.calls).toEqual([['market://details?id=build.rerun.app'], ['https://play.google.com/store/apps/details?id=build.rerun.app']])
    })
})
