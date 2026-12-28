import { describe, expect, it, vi } from 'vitest'

import { listOneDriveFolders, searchOneDriveFolders } from './drive-folders.onedrive'

const ITEMS: Record<string, Record<string, unknown>> = {
    'root!0': { id: 'root!0', name: 'root', root: {}, folder: { childCount: 2 } },
    'Family!1': { id: 'Family!1', name: 'Family', folder: { childCount: 3 }, parentReference: { id: 'root!0' } },
    'Taxes!2': { id: 'Taxes!2', name: 'Taxes', folder: { childCount: 0 }, parentReference: { id: 'Family!1' } },
    'Archive!3': { id: 'Archive!3', name: 'Archive', folder: { childCount: 1 }, parentReference: { id: 'root!0' } },
}

function fakeOneDrive() {
    return vi.fn(async (tool: string, args: Record<string, unknown>) => {
        if (tool === 'ONE_DRIVE_LIST_FOLDER_CHILDREN') return { successful: true, data: { value: [ITEMS['Family!1'], { id: 'note!9', name: 'note.txt', file: {} }, ITEMS['Archive!3']] }, error: null }
        if (tool === 'ONE_DRIVE_SEARCH_ITEMS') return { successful: true, data: { value: [ITEMS['Taxes!2'], { id: 'taxes.pdf!8', name: 'taxes.pdf', file: {}, parentReference: { id: 'Taxes!2' } }] }, error: null }
        if (tool === 'ONE_DRIVE_GET_ITEM') {
            const item = ITEMS[args.item_id as string]
            return item ? { successful: true, data: item, error: null } : { successful: false, data: null, error: 'itemNotFound' }
        }
        return { successful: false, data: null, error: `unexpected ${tool}` }
    })
}

describe('the folders of a OneDrive account (RER-1800)', () => {
    it('lists the folders of My files, by name, without the files beside them', async () => {
        const execute = fakeOneDrive()
        expect(await listOneDriveFolders(execute, null)).toEqual([
            { id: 'Archive!3', name: 'Archive', hasChildren: true },
            { id: 'Family!1', name: 'Family', hasChildren: true },
        ])
        expect(execute).toHaveBeenCalledWith('ONE_DRIVE_LIST_FOLDER_CHILDREN', expect.objectContaining({ use_me_drive: true, folder_path: '/' }))
        await listOneDriveFolders(execute, 'Family!1')
        expect(execute).toHaveBeenLastCalledWith('ONE_DRIVE_LIST_FOLDER_CHILDREN', expect.objectContaining({ folder_item_id: 'Family!1' }))
    })

    it('finds a folder by name with the path from the top of My files', async () => {
        expect(await searchOneDriveFolders(fakeOneDrive(), 'tax')).toEqual([
            {
                folder: { id: 'Taxes!2', name: 'Taxes', hasChildren: false },
                path: [
                    { id: 'Family!1', name: 'Family' },
                    { id: 'Taxes!2', name: 'Taxes' },
                ],
                inMyDrive: true,
            },
        ])
    })

    it('reads a level and a search page after page, where files crowd out the folders', async () => {
        const execute = vi.fn(async (tool: string, args: Record<string, unknown>) => {
            if (tool === 'ONE_DRIVE_GET_ITEM') {
                const item = ITEMS[args.item_id as string]
                return item ? { successful: true, data: { item }, error: null } : { successful: false, data: null, error: 'itemNotFound' }
            }
            if (args.page_token === 'page-2') return { successful: true, data: { value: [ITEMS['Family!1']] }, error: null }
            return { successful: true, data: { value: [{ id: 'note!9', name: 'note.txt', file: {}, parentReference: { id: 'root!0' } }], next_page_token: 'page-2' }, error: null }
        })
        expect(await listOneDriveFolders(execute, null)).toEqual([{ id: 'Family!1', name: 'Family', hasChildren: true }])
        expect(await searchOneDriveFolders(execute, 'fam')).toEqual([{ folder: { id: 'Family!1', name: 'Family', hasChildren: true }, path: [{ id: 'Family!1', name: 'Family' }], inMyDrive: true }])
        expect(execute).toHaveBeenCalledWith('ONE_DRIVE_SEARCH_ITEMS', expect.objectContaining({ q: 'fam', page_token: 'page-2' }))
    })

    it('says when OneDrive does not answer', async () => {
        const execute = vi.fn(async () => ({ successful: false, data: null, error: 'Service unavailable' }))
        await expect(listOneDriveFolders(execute, null)).rejects.toThrow('Service unavailable')
    })
})
