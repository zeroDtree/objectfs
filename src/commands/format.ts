import type { ResolvedCommandContext } from "just-bash";
import type { ObjectFsAdapter } from "../adapter.js";
import { resolvePath } from "../path.js";
import type { NodeStat } from "../provider.js";

export function resolveArg(ctx: ResolvedCommandContext, path: string): string {
  return resolvePath(ctx.cwd, path);
}

export async function requireNode(
  fs: ObjectFsAdapter,
  ctx: ResolvedCommandContext,
  path: string,
  follow = true,
): Promise<NodeStat> {
  return fs.nodeStat(resolveArg(ctx, path), follow);
}

export function formatCaps(stat: NodeStat): string {
  return [
    `Node: ${stat.path}`,
    `Kind: ${stat.kind}`,
    `Read:            ${yesNo(stat.capabilities.read)}`,
    `Write:           ${yesNo(stat.capabilities.write)}`,
    `List:            ${yesNo(stat.capabilities.list)}`,
    `Create Children: ${yesNo(stat.capabilities.createChild)}`,
    `Delete Children: ${yesNo(stat.capabilities.deleteChild)}`,
    `Rename Children: ${yesNo(stat.capabilities.renameChild)}`,
    `Update Existing: ${yesNo(stat.capabilities.write || stat.kind === "directory")}`,
    "",
  ].join("\n");
}

function yesNo(value: boolean): string {
  return value ? "YES" : "NO";
}
