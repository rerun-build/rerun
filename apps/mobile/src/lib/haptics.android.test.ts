import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics'
import { Platform } from 'react-native'

import * as Haptics from '@/lib/haptics'

const describeOnAndroid = Platform.OS === 'android' ? describe : describe.skip

describeOnAndroid('haptics on Android', () => {
    const onApi = (version: number) => jest.spyOn(Platform, 'Version', 'get').mockReturnValue(version)
    const played = () => jest.mocked(performAndroidHapticsAsync).mock.calls.map(([type]) => type)

    beforeEach(() => jest.mocked(performAndroidHapticsAsync).mockClear())
    afterEach(() => jest.restoreAllMocks())

    it("plays the system's own feedback rather than a vibrator pattern", async () => {
        onApi(36)
        await Haptics.selectionAsync()
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        expect(played()).toEqual([
            AndroidHaptics.Segment_Tick,
            AndroidHaptics.Virtual_Key,
            AndroidHaptics.Context_Click,
            AndroidHaptics.Long_Press,
            AndroidHaptics.Confirm,
            AndroidHaptics.Reject,
        ])
    })

    it('stands in for a constant that Android 13 does not have yet', async () => {
        onApi(33)
        await Haptics.selectionAsync()
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        expect(played()).toEqual([AndroidHaptics.Clock_Tick, AndroidHaptics.Confirm, AndroidHaptics.Reject])
    })

    it('plays only what Android 10 knows', async () => {
        onApi(29)
        await Haptics.selectionAsync()
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        expect(played()).toEqual([AndroidHaptics.Clock_Tick, AndroidHaptics.Context_Click, AndroidHaptics.Long_Press])
    })
})
