import { reportBestEffortFailure } from '@rerun/contracts'
import * as Clipboard from 'expo-clipboard'
import * as Sharing from 'expo-sharing'
import { Linking, Platform, Share } from 'react-native'

import * as Haptics from '@/lib/haptics'

// What a share sends: the text (a link in it), and a picture when there is one.
export type SharePayload = { text: string; url: string; image?: string | null; subject?: string }

// The system sheet. A picture goes alone: the sheet takes a file or a text, not both, and the link
// reaches the picture's targets through the other buttons.
export async function shareWithSystem({ text, url, image }: SharePayload): Promise<void> {
    if (image) return Sharing.shareAsync(image, { mimeType: 'image/png', UTI: 'public.png' }).catch(error => reportBestEffortFailure(error, 'mobile.share.system'))
    // iOS shares the url as it is; Android only carries the text.
    await Share.share(Platform.OS === 'ios' ? { url, message: text } : { message: text }).catch(error => reportBestEffortFailure(error, 'mobile.share.system'))
}

export async function shareByMessages({ text }: SharePayload): Promise<void> {
    await Linking.openURL(`sms:${Platform.OS === 'ios' ? '&' : '?'}body=${encodeURIComponent(text)}`).catch(error => reportBestEffortFailure(error, 'mobile.share.messages'))
}

// WhatsApp opens on the text; the link's preview carries the card. Without the app, the system sheet.
export async function shareByWhatsApp(payload: SharePayload): Promise<void> {
    await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(payload.text)}`).catch(() => shareWithSystem({ ...payload, image: null }))
}

export async function shareByMail({ text, subject }: SharePayload): Promise<void> {
    await Linking.openURL(`mailto:?subject=${encodeURIComponent(subject ?? '')}&body=${encodeURIComponent(text)}`).catch(error => reportBestEffortFailure(error, 'mobile.share.mail'))
}

export async function copyLink({ url }: SharePayload): Promise<void> {
    await Clipboard.setStringAsync(url)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
}
