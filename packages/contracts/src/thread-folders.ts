import { z } from "zod";

// A folder holds sub-folders, and those hold conversations only: two levels read at a glance.
export const THREAD_FOLDER_DEPTH_MAX = 2;
export const THREAD_FOLDER_NAME_MAX = 60;

const folderIdSchema = z.string().min(1).max(100);
export const threadFolderNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(THREAD_FOLDER_NAME_MAX);

// The folders a person sorts a coworker's conversations into, as the coworker's engine keeps them:
// `sessionIds` are the engine sessions filed directly in it.
export const engineThreadFolderSchema = z.object({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  sessionIds: z.array(z.string()),
});
export type EngineThreadFolder = z.infer<typeof engineThreadFolderSchema>;
export const engineThreadFoldersSchema = z.object({
  folders: z.array(engineThreadFolderSchema),
});

export const createThreadFolderSchema = z.object({
  name: threadFolderNameSchema,
  parentId: folderIdSchema.nullable(),
});
export const renameThreadFolderSchema = z.object({
  name: threadFolderNameSchema,
});
// Where a conversation is filed; null takes it out of its folder.
export const fileConversationSchema = z.object({
  folderId: folderIdSchema.nullable(),
});

// A folder as the apps show it. `conversationIds`: the conversations filed directly in it, archived
// ones left out, for an app that holds the whole list to leave them out of their places; `count`: how many.
export const threadFolderSchema = z.object({
  id: z.string(),
  name: z.string(),
  parentId: z.string().nullable(),
  count: z.number().int(),
  conversationIds: z.array(z.string()),
});
export type ThreadFolder = z.infer<typeof threadFolderSchema>;
// `available`: false while the coworker's engine predates folders; the apps then show none.
export const threadFoldersSchema = z.object({
  folders: z.array(threadFolderSchema),
  available: z.boolean(),
});
export type ThreadFolders = z.infer<typeof threadFoldersSchema>;

// What a list of threads keeps: the threads in no folder, or those filed in one.
export const THREAD_FOLDER_NONE = "none";
export const threadFolderFilterSchema = z.union([
  z.literal(THREAD_FOLDER_NONE),
  folderIdSchema,
]);
export type ThreadFolderFilter = z.infer<typeof threadFolderFilterSchema>;

// `count`: the conversations filed directly in the folder, not in its sub-folders.
export type ThreadFolderNode = ThreadFolder & {
  depth: number;
  children: ThreadFolderNode[];
};

const byName = (a: ThreadFolder, b: ThreadFolder) =>
  a.name.localeCompare(b.name);

export function folderTree(
  folders: readonly ThreadFolder[],
): ThreadFolderNode[] {
  const nodesOf = (
    parentId: string | null,
    depth: number,
  ): ThreadFolderNode[] =>
    folders
      .filter((folder) => folder.parentId === parentId)
      .sort(byName)
      .map((folder) => ({
        ...folder,
        depth,
        children: nodesOf(folder.id, depth + 1),
      }));
  return nodesOf(null, 0);
}

// Every folder of the tree in reading order, each after its parent.
export function flatFolders(
  tree: readonly ThreadFolderNode[],
): ThreadFolderNode[] {
  return tree.flatMap((node) => [node, ...flatFolders(node.children)]);
}

// From the top folder down to `id`, for a breadcrumb.
export function folderPath(
  folders: readonly ThreadFolder[],
  id: string | null,
): ThreadFolder[] {
  const path: ThreadFolder[] = [];
  let current = id ? folders.find((folder) => folder.id === id) : undefined;
  while (current) {
    path.unshift(current);
    const parentId: string | null = current.parentId;
    current = parentId
      ? folders.find((folder) => folder.id === parentId)
      : undefined;
  }
  return path;
}

// What a folder and its sub-folders hold together, shown on a folder that is folded.
export function totalOf(node: ThreadFolderNode): number {
  return (
    node.count + node.children.reduce((sum, child) => sum + totalOf(child), 0)
  );
}
