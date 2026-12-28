// The tab bar's icons on Android, which takes an image rather than a drawn glyph: the glyphs of `ICONS`
// rasterized (lucide here, Nucleo in Rerun Cloud). iOS draws SF Symbols.
export const TAB_ICONS: Record<'users' | 'brain' | 'lock-keyhole' | 'settings' | 'search', number> = {
    users: require('../../assets/tab-icons/users.png'),
    brain: require('../../assets/tab-icons/brain.png'),
    'lock-keyhole': require('../../assets/tab-icons/lock-keyhole.png'),
    settings: require('../../assets/tab-icons/settings.png'),
    search: require('../../assets/tab-icons/search.png'),
}
