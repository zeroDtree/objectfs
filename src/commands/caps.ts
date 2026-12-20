import { defineCommand } from "just-bash";
import type { ObjectFsAdapter } from "../adapter.js";
import { formatCaps, requireNode } from "./format.js";

export function capsCommand(fs: ObjectFsAdapter) {
  return defineCommand("caps", async (args, ctx) => {
    const paths = args.filter((arg) => !arg.startsWith("-"));
    const targets = paths.length > 0 ? paths : ["."];

    try {
      const blocks: string[] = [];
      for (const path of targets) {
        blocks.push(formatCaps(await requireNode(fs, ctx, path, false)).trimEnd());
      }
      return { stdout: `${blocks.join("\n\n")}\n`, stderr: "", exitCode: 0 };
    } catch (error) {
      return {
        stdout: "",
        stderr: `caps: ${error instanceof Error ? error.message : String(error)}\n`,
        exitCode: 1,
      };
    }
  });
}
