import { useLayoutEffect } from 'react'

// next-themes writes one theme for every frame of the page: a framed page holds on to its own.
export function useFrameTheme(theme: 'light' | 'dark') {
    useLayoutEffect(() => {
        const root = document.documentElement
        const other = theme === 'dark' ? 'light' : 'dark'
        const hold = () => {
            if (root.classList.contains(theme) && !root.classList.contains(other)) return
            root.classList.remove(other)
            root.classList.add(theme)
            root.style.colorScheme = theme
        }
        hold()
        const observer = new MutationObserver(hold)
        observer.observe(root, { attributes: true, attributeFilter: ['class'] })
        return () => observer.disconnect()
    }, [theme])
}
