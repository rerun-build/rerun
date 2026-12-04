import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY } from '@/lib/chat/chat-text-size-keys'

// Puts the size saved on this device back on <html> before the first paint, so a conversation never
// jumps from one text size to another on reload.
const SCRIPT = `try{var s=localStorage.getItem(${JSON.stringify(CHAT_TEXT_SIZE_STORAGE_KEY)});if(s==='small'||s==='large')document.documentElement.setAttribute(${JSON.stringify(CHAT_TEXT_SIZE_ATTRIBUTE)},s)}catch(e){}`

export function ChatTextSizeBootstrap() {
    return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
}
