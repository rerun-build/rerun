// The attributes of a block the hub writes into a message (a quote, the end of a job). Builds already
// in people's hands read them back by undoing exactly these two, so `<` and `>` stay as they are.
export const escapeMarkerAttribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
export const unescapeMarkerAttribute = (value: string) => value.replaceAll('&quot;', '"').replaceAll('&amp;', '&')
