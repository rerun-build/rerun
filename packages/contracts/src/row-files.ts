import { z } from 'zod'

export const ROW_FILE_STATUSES = ['requested', 'received', 'verified'] as const
export const rowFileStatusSchema = z.enum(ROW_FILE_STATUSES)
export type RowFileStatus = z.infer<typeof rowFileStatusSchema>

/** Every file of a row sits under this folder of the files next to its database: `row-files/<table>/<rowid>/`. */
export const ROW_FILES_DIR = 'row-files'

export const ROW_FILE_LABEL_MAX = 200

export const rowFileAuthorSchema = z.object({ id: z.string().min(1), name: z.string() })
export type RowFileAuthor = z.infer<typeof rowFileAuthorSchema>

export const rowFileUploadSchema = z.object({
    path: z.string().min(1),
    name: z.string().min(1),
    size: z.number().int().nonnegative(),
    mime: z.string(),
})
export type RowFileUpload = z.infer<typeof rowFileUploadSchema>

/** One piece a row expects: asked for by name, then filled with a file, then checked by someone. */
export const rowFileSchema = z.object({
    id: z.string(),
    table: z.string(),
    rowKey: z.string(),
    label: z.string(),
    status: rowFileStatusSchema,
    file: rowFileUploadSchema.nullable(),
    requestedBy: z.string().nullable(),
    uploadedBy: rowFileAuthorSchema.nullable(),
    uploadedAt: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
})
export type RowFile = z.infer<typeof rowFileSchema>

/** A piece asked for by name (no file), or a file dropped on the row (received at once). */
export const rowFileCreateSchema = z
    .object({
        label: z.string().trim().min(1).max(ROW_FILE_LABEL_MAX).optional(),
        file: rowFileUploadSchema.optional(),
        by: rowFileAuthorSchema,
    })
    .refine(input => input.label !== undefined || input.file !== undefined, { message: 'A piece needs a label or a file.' })
export type RowFileCreate = z.infer<typeof rowFileCreateSchema>

/** Fills a requested piece with its file, or moves a piece to another status. */
export const rowFileUpdateSchema = z
    .object({
        status: rowFileStatusSchema.optional(),
        file: rowFileUploadSchema.optional(),
        by: rowFileAuthorSchema,
    })
    .refine(input => input.status !== undefined || input.file !== undefined, { message: 'Nothing to update.' })
export type RowFileUpdate = z.infer<typeof rowFileUpdateSchema>

export const engineRowFilesSchema = z.object({ files: z.array(rowFileSchema) })
export const engineRowFileSchema = z.object({ file: rowFileSchema })
