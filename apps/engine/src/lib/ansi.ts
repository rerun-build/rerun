const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g

// What a CLI printed, without the colour and cursor codes it writes to a terminal.
export const withoutAnsi = (text: string): string => text.replace(ANSI, '')
