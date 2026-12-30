import { Fragment, type ReactNode } from 'react'

// A long name (a domain, a tool) that wraps after its separators, never in the middle of a word.
export function breakableAfter(separator: string, text: string): ReactNode {
    return text.split(separator).map((part, index) => (
        <Fragment key={index}>
            {index > 0 && separator}
            {index > 0 && <wbr />}
            {part}
        </Fragment>
    ))
}
