// Over the Home or a chat only: a sheet that opens on its own never lands on top of one the person opened.
export function quietScreen(pathname: string): boolean {
    return pathname === '/' || pathname.startsWith('/chat/')
}
