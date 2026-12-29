import { describe, expect, it } from "vitest";

import {
  flatFolders,
  folderPath,
  folderTree,
  totalOf,
  type ThreadFolder,
} from "./thread-folders";

const folder = (
  id: string,
  name: string,
  count: number,
  parentId: string | null = null,
): ThreadFolder => ({ id, name, parentId, count, conversationIds: [] });

const folders = [
  folder("r", "Recruiting", 2),
  folder("c", "Clients", 1),
  folder("g", "Globex", 1, "c"),
  folder("a", "Acme", 2, "c"),
];

describe("thread folders", () => {
  it("draws the tree by name, each sub-folder after its parent", () => {
    expect(
      flatFolders(folderTree(folders)).map((node) => [node.name, node.depth]),
    ).toEqual([
      ["Clients", 0],
      ["Acme", 1],
      ["Globex", 1],
      ["Recruiting", 0],
    ]);
  });

  it("reads the path from the top folder down", () => {
    expect(folderPath(folders, "a").map((node) => node.name)).toEqual([
      "Clients",
      "Acme",
    ]);
    expect(folderPath(folders, null)).toEqual([]);
    expect(folderPath(folders, "gone")).toEqual([]);
  });

  it("counts a folder with its sub-folders once folded", () => {
    const [clients] = folderTree(folders);
    expect(totalOf(clients!)).toBe(4);
  });
});
