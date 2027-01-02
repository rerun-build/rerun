import * as Haptics from '@/lib/haptics'

// A yes feels like something done, a no is a light tap: refusing is not an error.
export function decisionHaptic(approved: boolean) {
    if (approved) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    else Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
}
