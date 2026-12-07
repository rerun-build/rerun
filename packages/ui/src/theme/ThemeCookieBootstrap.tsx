import { THEME_COOKIE, THEME_STORAGE_KEY } from './theme-cookie'

// Seeds next-themes' localStorage from the shared cookie, so a first visit on the other subdomain
// inherits the theme already chosen. Must be rendered BEFORE <ThemeProvider>: both scripts are
// inline and run in document order, and next-themes' reads localStorage right after. This variant
// does not call `cookies()`, so pages stay static (the landing relies on it for SEO).
const SCRIPT = `try{var k=${JSON.stringify(THEME_STORAGE_KEY)};if(!localStorage.getItem(k)){var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=([^;]*)/);if(m)localStorage.setItem(k,decodeURIComponent(m[1]))}}catch(e){}`

export function ThemeCookieBootstrap() {
    return <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
}
