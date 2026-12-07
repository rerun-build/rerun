// The letters an avatar shows when it has no picture: the first letter of the first two words.
export function initialsOf(name: string): string {
    return name
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(word => word.charAt(0))
        .join('')
        .toUpperCase()
}

// The same for a name that may be an email or a handle, cut on its separators too: `jane.doe@acme.com`
// reads JD.
export function handleInitialsOf(name: string): string {
    return name
        .split(/[\s@._-]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part.charAt(0))
        .join('')
        .toUpperCase()
}
