// Next aliases this specifier to the Flight client it bundles, the one that knows the app's server actions.
declare module 'react-server-dom-webpack/client' {
    export function encodeReply(value: unknown): Promise<string | FormData>
}
