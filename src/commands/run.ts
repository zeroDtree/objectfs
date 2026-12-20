import { defineCommand } from "just-bash";
import type { ObjectFsAdapter } from "../adapter.js";
import { resolveArg } from "./format.js";

export function runCommand(fs: ObjectFsAdapter) {
  return defineCommand("run", async (args, ctx) => {
    const [path, ...rest] = args;
    if (!path) {
      return { stdout: "", stderr: "run: missing action path\n", exitCode: 1 };
    }

    const absolute = resolveArg(ctx, path);
    try {
      const stat = await fs.nodeStat(absolute, true);
      if (!stat.capabilities.execute || !fs.provider.execute) {
        return {
          stdout: "",
          stderr: `run: cannot execute '${absolute}': execute=false\n`,
          exitCode: 1,
        };
      }
      return await fs.provider.execute(absolute, rest);
    } catch (error) {
      return {
        stdout: "",
        stderr: `run: ${error instanceof Error ? error.message : String(error)}\n`,
        exitCode: 1,
      };
    }
  });
}
