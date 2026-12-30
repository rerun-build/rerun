// What the gate and viewer pages leave in the document, so the app chrome of the root layout
// (service worker, cookie banner, deploy watcher) stays off a published host.
export const PUBLISHED_PAGE_MARKER = 'data-rerun-published-page'

// On a Markdown or CSV file once the visitor's browser has drawn it: what a capture of the page waits for.
export const VIEWER_DOCUMENT_READY = 'data-viewer-document'
