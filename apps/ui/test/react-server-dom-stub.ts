// Under test a server action is the plain function its module exports: it has no id to read.
export async function encodeReply(): Promise<string> {
    throw new Error('A test has no server reference to encode')
}
