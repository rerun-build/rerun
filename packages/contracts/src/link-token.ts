import { z } from 'zod'

// The token of a link sent by email (an invitation) is the capability itself:
// it is parsed into a bounded string before it names a row.
export const linkTokenSchema = z.string().min(1).max(100)
