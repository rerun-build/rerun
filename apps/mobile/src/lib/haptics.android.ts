import { AndroidHaptics, ImpactFeedbackStyle, NotificationFeedbackType, performAndroidHapticsAsync } from 'expo-haptics'
import { Platform } from 'react-native'

export { ImpactFeedbackStyle, NotificationFeedbackType }

// expo-haptics plays iOS's patterns on Android through the vibrator, a raw buzz that runs strong on a
// Pixel. The system's own feedback constants are tuned per device, as Android's own apps feel. A constant
// the phone's Android does not have yet throws and nothing is felt: an older one stands in for it.
const ANDROID_11 = 30
const ANDROID_14 = 34

function since(version: number, feedback: AndroidHaptics, older: AndroidHaptics): AndroidHaptics {
    return Number(Platform.Version) >= version ? feedback : older
}

export function selectionAsync(): Promise<void> {
    return performAndroidHapticsAsync(since(ANDROID_14, AndroidHaptics.Segment_Tick, AndroidHaptics.Clock_Tick))
}

export function impactAsync(style: ImpactFeedbackStyle = ImpactFeedbackStyle.Medium): Promise<void> {
    const heavy = style === ImpactFeedbackStyle.Heavy || style === ImpactFeedbackStyle.Rigid
    return performAndroidHapticsAsync(heavy ? AndroidHaptics.Long_Press : style === ImpactFeedbackStyle.Medium ? AndroidHaptics.Context_Click : AndroidHaptics.Virtual_Key)
}

export function notificationAsync(type: NotificationFeedbackType = NotificationFeedbackType.Success): Promise<void> {
    return performAndroidHapticsAsync(type === NotificationFeedbackType.Success ? since(ANDROID_11, AndroidHaptics.Confirm, AndroidHaptics.Context_Click) : since(ANDROID_11, AndroidHaptics.Reject, AndroidHaptics.Long_Press))
}
