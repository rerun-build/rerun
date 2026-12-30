import 'server-only'

import { COWORKER_STICKER_MAX_CHARS, COWORKER_STICKER_SIZE, type CoworkerSticker } from '@rerun/contracts'

import { AppError } from '@/lib/i18n/action-error'
import { safeSharp } from '@/lib/images/safe-sharp'

// Shrinks a picture a phone picked to the sticker's square, centred, its proportions and its
// transparency kept, as a PNG: what the web's picker does in the browser.
export async function shrinkStickerPicture(base64: string): Promise<CoworkerSticker> {
    const png = await safeSharp(Buffer.from(base64, 'base64'), { limitInputPixels: 50_000_000 })
        .then(picture =>
            picture
                .rotate()
                .resize(COWORKER_STICKER_SIZE, COWORKER_STICKER_SIZE, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
                .png({ compressionLevel: 9 })
                .toBuffer(),
        )
        .catch(() => {
            throw new AppError('stickerPictureUnreadable')
        })
    const src = `data:image/png;base64,${png.toString('base64')}`
    if (src.length > COWORKER_STICKER_MAX_CHARS) throw new AppError('stickerPictureTooLarge')
    return { kind: 'image', src }
}
