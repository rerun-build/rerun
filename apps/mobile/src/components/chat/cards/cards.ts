export type SizeUnit = 'b' | 'kb' | 'mb'

// A file's size as the web card rounds it: whole bytes and kilobytes, megabytes to one decimal.
export function sizeParts(size: number): { unit: SizeUnit; value: number; fractionDigits: number } {
    if (size < 1024) return { unit: 'b', value: size, fractionDigits: 0 }
    if (size < 1024 * 1024) return { unit: 'kb', value: Math.round(size / 1024), fractionDigits: 0 }
    return { unit: 'mb', value: size / (1024 * 1024), fractionDigits: 1 }
}
