import { errorMessage } from '@rerun/contracts'
import { Alert, type AlertButton } from 'react-native'

import { translatorFor } from '@/i18n/translator'

/** What the person asked for was refused: the hub's own sentence when there is one, otherwise "try again shortly". */
export function alertRefused(title: string, error: unknown, buttons?: AlertButton[]): void {
    const message = errorMessage(error, translatorFor('mobileCommon')('errors.tryAgainShortly'))
    if (buttons) Alert.alert(title, message, buttons)
    else Alert.alert(title, message)
}
