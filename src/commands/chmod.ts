import { defineCommand } from "just-bash";
import { resolveArg } from "./format.js";

export const chmodCommand = defineCommand("chmod", async (args, ctx) => {
  const files = args.filter((arg) => !arg.startsWith("-"));
  if (files.length < 2) {
    return { stdout: "", stderr: "chmod: missing operand\n", exitCode: 1 };
  }

  const modeArg = files[0]!;
  const targets = files.slice(1);
  const numericMode = /^[0-7]+$/.test(modeArg) ? Number.parseInt(modeArg, 8) : 0o644;
  let stderr = "";
  let exitCode = 0;

  for (const target of targets) {
    const absolute = resolveArg(ctx, target);
    try {
      await ctx.fs.chmod(absolute, numericMode);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      stderr += `chmod: ${message}\n`;
      exitCode = 1;
    }
  }

  return { stdout: "", stderr, exitCode };
});
