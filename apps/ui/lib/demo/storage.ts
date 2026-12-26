class MemoryStorage implements Storage {
    private entries = new Map<string, string>()
    get length() {
        return this.entries.size
    }
    clear() {
        this.entries.clear()
    }
    getItem(key: string) {
        return this.entries.get(key) ?? null
    }
    key(index: number) {
        return [...this.entries.keys()][index] ?? null
    }
    removeItem(key: string) {
        this.entries.delete(key)
    }
    setItem(key: string, value: string) {
        this.entries.set(key, String(value))
    }
}

// A demo starts the same for every visitor and leaves nothing behind: what the app keeps in the browser
// (the view chosen, the open conversations, a cookie) lives in memory for the page's lifetime, and never
// mixes with the visitor's own account on the same address.
export function isolateDemoStorage() {
    Object.defineProperty(window, 'localStorage', { value: new MemoryStorage(), configurable: true })
    Object.defineProperty(window, 'sessionStorage', { value: new MemoryStorage(), configurable: true })
    const cookies = new Map<string, string>()
    Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: () => [...cookies].map(([name, value]) => `${name}=${value}`).join('; '),
        set: (written: string) => {
            const [pair, ...attributes] = written.split(';')
            const separator = pair.indexOf('=')
            if (separator < 0) return
            const name = pair.slice(0, separator).trim()
            const expired = attributes.some(attribute => /^\s*max-age=0\s*$/i.test(attribute) || (/^\s*expires=/i.test(attribute) && Date.parse(attribute.split('=')[1]) < Date.now()))
            if (expired) cookies.delete(name)
            else cookies.set(name, pair.slice(separator + 1).trim())
        },
    })
}
