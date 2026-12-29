import { APP_FONT_ATTRIBUTE, APP_FONT_STORAGE_KEY, APP_FONTS } from '@/lib/app-font-keys'
import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY, CHAT_TEXT_SIZES } from '@/lib/chat/chat-text-size-keys'
import { CHAT_WIDTH_ATTRIBUTE, CHAT_WIDTH_STORAGE_KEY, CHAT_WIDTHS } from '@/lib/chat/chat-width-keys'

const RESTORED = [
    { key: CHAT_TEXT_SIZE_STORAGE_KEY, attribute: CHAT_TEXT_SIZE_ATTRIBUTE, values: CHAT_TEXT_SIZES.filter(size => size !== 'default') },
    { key: CHAT_WIDTH_STORAGE_KEY, attribute: CHAT_WIDTH_ATTRIBUTE, values: CHAT_WIDTHS.filter(width => width !== 'default') },
    { key: APP_FONT_STORAGE_KEY, attribute: APP_FONT_ATTRIBUTE, values: APP_FONTS.filter(font => font !== 'default') },
]

// Puts the chat text size, the chat width and the font saved on this device back on <html> before the
// first paint, so the page never jumps from one size, width or font to another on reload.
const SCRIPT = `try{${JSON.stringify(RESTORED)}.forEach(function(p){var v=localStorage.getItem(p.key);if(p.values.indexOf(v)>=0)document.documentElement.setAttribute(p.attribute,v)})}catch(e){}`

export function DisplayPreferencesBootstrap() {
    return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
}
