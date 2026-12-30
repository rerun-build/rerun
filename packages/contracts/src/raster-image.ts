const matches = (bytes: Uint8Array, offset: number, signature: number[]): boolean => signature.every((byte, index) => bytes[offset + index] === byte)
const ascii = (text: string): number[] => [...text].map(char => char.charCodeAt(0))

const SIGNATURES = [
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    [0xff, 0xd8, 0xff],
    ascii('GIF87a'),
    ascii('GIF89a'),
    ascii('II*\0'),
    ascii('MM\0*'),
]

// Whether the bytes open like a picture made of pixels: PNG, JPEG, GIF, TIFF, WebP, AVIF or HEIC. It names
// what is safe to decode and never looks for an SVG, which hides behind a byte order mark, spaces, gzip or a
// comment: whatever is not recognised here is to be treated as one (RER-1996).
export function isRasterImage(bytes: Uint8Array): boolean {
    if (SIGNATURES.some(signature => matches(bytes, 0, signature))) return true
    if (matches(bytes, 0, ascii('RIFF')) && matches(bytes, 8, ascii('WEBP'))) return true
    // The size of the box comes before `ftyp`. Without its leading zeros, `<!--ftypavif--><svg>` would pass.
    return matches(bytes, 0, [0, 0]) && matches(bytes, 4, ascii('ftyp'))
}
