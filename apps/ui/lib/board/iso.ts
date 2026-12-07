// The isometric logic now lives in the shared package @rerun/ui/iso-grid.
// We re-export the pure subpath (no React/client) for the existing consumers (server actions,
// services, ...) that import `@/lib/board/iso`.
export * from '@rerun/ui/iso-grid/iso'
