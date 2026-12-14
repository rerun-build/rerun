// An A/B arm drawn from a key rather than stored: the same key gives the same number in [0, 1) on
// the server and in the browser, so both agree without a column. FNV-1a, 32 bits, then murmur3's
// finalizer: FNV alone barely moves the high bits on the last characters, which is where
// consecutive ids differ, and split them 47/53 instead of half and half.
export function unitHash(input: string): number {
    let hash = 0x811c9dc5
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i)
        hash = Math.imul(hash, 0x01000193)
    }
    hash ^= hash >>> 16
    hash = Math.imul(hash, 0x85ebca6b)
    hash ^= hash >>> 13
    hash = Math.imul(hash, 0xc2b2ae35)
    hash ^= hash >>> 16
    return (hash >>> 0) / 0x1_0000_0000
}
