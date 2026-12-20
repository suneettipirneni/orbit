import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { CoreCollection } from "@orbit/anki.js";
import {
  movableTagBranches,
  validTagCatalogAction,
  type Commands,
  type TagCatalogAction,
} from "@orbit/contracts";
import { operationTickets, undoStatus, type UndoReceipt } from "../editor/tickets.ts";

interface TagBranch {
  /** Name identifying this tag branch. */
  name: string;
  /** Nested entries belonging to this tag branch. */
  children: TagBranch[];
}
function paths(branches: TagBranch[], parent: string, names: string[]) {
  for (const branch of branches) {
    const name = parent ? parent + "::" + branch.name : branch.name;
    names.push(name);
    paths(branch.children, name, names);
  }
}
export function tagPaths(core: CoreCollection) {
  const result: string[] = [];
  paths(core.invoke<TagBranch>("TagTree").children, "", result);
  return result;
}

type Receipt = Commands["changeTagCatalog"]["output"];
export function tagCatalogCommands(
  core: CoreCollection,
  issueUndo: (entry: UndoReceipt) => string,
) {
  const tickets = operationTickets<{
    version: string;
    applied?: { action: TagCatalogAction; receipt: Receipt; status: ReturnType<typeof undoStatus> };
  }>("Manage tags");
  function version() {
    const registered = core.invoke<{ vals: string[] }>("AllTags").vals;
    return createHash("sha256").update(JSON.stringify(registered.sort())).digest("hex");
  }
  function edit(action: TagCatalogAction): number {
    if (action.kind === "clear") return core.invoke<{ count: number }>("ClearUnusedTags").count;
    const catalog = new Set(tagPaths(core));
    if (action.kind === "move") {
      if (
        (action.parent && !catalog.has(action.parent)) ||
        action.names.some((name) => !catalog.has(name))
      )
        throw Error("A selected tag or destination no longer exists.");
      const tags = movableTagBranches(action.names, action.parent);
      if (!tags.length) throw Error("Choose a different parent tag.");
      return core.invoke<{ count: number }>("ReparentTags", { tags, newParent: action.parent })
        .count;
    }
    if (!catalog.has(action.name)) throw Error("This tag no longer exists.");
    if (action.kind === "remove")
      return core.invoke<{ count: number }>("RemoveTags", { val: action.name }).count;
    return core.invoke<{ count: number }>("RenameTags", {
      currentPrefix: action.name,
      newPrefix: action.newName,
    }).count;
  }
  return {
    tagCatalog() {
      return { ticket: tickets.issue({ version: version() }), names: tagPaths(core) };
    },
    changeTagCatalog({ ticket, action }: Commands["changeTagCatalog"]["input"]): Receipt {
      if (!validTagCatalogAction(action)) throw Error("Enter a valid tag name.");
      const plan = tickets.get(ticket);
      const before = undoStatus(core);
      if (
        plan.applied &&
        isDeepStrictEqual(action, plan.applied.action) &&
        isDeepStrictEqual(before, plan.applied.status)
      )
        return plan.applied.receipt;
      if (plan.applied || version() !== plan.version)
        throw Error("Tags changed. Reopen Manage tags.");
      const changed = edit(action);
      const after = undoStatus(core);
      const receipt = {
        changed,
        ...(after.undo && after.lastStep !== before.lastStep
          ? { undoTicket: issueUndo({ undoStatus: after }) }
          : {}),
      };
      plan.applied = { action, receipt, status: after };
      return receipt;
    },
  };
}
