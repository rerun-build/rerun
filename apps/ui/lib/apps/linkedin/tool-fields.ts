// The fields of a tool's input that the classic, Sales Navigator and Recruiter tools of LinkedIn share.

export const count = (max: number) => ({ type: 'integer', minimum: 1, maximum: max, description: `How many to return, at most ${max}.` })
export const offset = { type: 'integer', minimum: 0 }
export const companyUrl = { type: 'string', description: 'LinkedIn company page URL, e.g. https://www.linkedin.com/company/stripe/' }
export const stringList = (description?: string) => ({ type: 'array', items: { type: 'string' }, ...(description ? { description } : {}) })
export const minMax = { type: 'object', properties: { min: { type: 'number' }, max: { type: 'number' } } }
export const cursor = { type: 'string', description: 'next_cursor from the previous answer, to read the next page' }
