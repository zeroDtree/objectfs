import { defineCommand } from "just-bash";
import { resolveArg } from "./format.js";

interface Replacement {
  oldText: string;
  newText: string;
}

interface Match {
  start: number;
  end: number;
  newText: string;
}

export const editCommand = defineCommand("edit", async (args, ctx) => {
  try {
    const { path, replacements } = parseEditArgs(args);
    const absolute = resolveArg(ctx, path);
    const current = await ctx.fs.readFile(absolute);
    const next = applyReplacements(current, replacements);
    await ctx.fs.writeFile(absolute, next);
    return { stdout: "", stderr: "", exitCode: 0 };
  } catch (error) {
    return {
      stdout: "",
      stderr: `edit: ${error instanceof Error ? error.message : String(error)}\n`,
      exitCode: 1,
    };
  }
});

export function parseEditArgs(args: string[]): {
  path: string;
  replacements: Replacement[];
} {
  let path: string | undefined;
  let pendingOld: string | undefined;
  const replacements: Replacement[] = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--old") {
      if (pendingOld !== undefined) {
        throw new Error("missing --new for previous --old");
      }
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error("missing value for --old");
      }
      if (value.length === 0) {
        throw new Error("--old cannot be empty");
      }
      pendingOld = value;
      index += 1;
      continue;
    }
    if (arg === "--new") {
      if (pendingOld === undefined) {
        throw new Error("--new requires a preceding --old");
      }
      const value = args[index + 1];
      if (value === undefined) {
        throw new Error("missing value for --new");
      }
      replacements.push({ oldText: pendingOld, newText: value });
      pendingOld = undefined;
      index += 1;
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`unknown option '${arg}'`);
    }
    if (path !== undefined) {
      throw new Error(`unexpected operand '${arg}'`);
    }
    path = arg;
  }

  if (!path) {
    throw new Error("missing file operand");
  }
  if (pendingOld !== undefined) {
    throw new Error("missing --new for previous --old");
  }
  if (replacements.length === 0) {
    throw new Error("at least one --old/--new pair is required");
  }

  return { path, replacements };
}

export function applyReplacements(
  content: string,
  replacements: Replacement[],
): string {
  const matches: Match[] = [];

  for (const replacement of replacements) {
    const start = findUniqueIndex(content, replacement.oldText);
    matches.push({
      start,
      end: start + replacement.oldText.length,
      newText: replacement.newText,
    });
  }

  matches.sort((left, right) => left.start - right.start);
  for (let index = 1; index < matches.length; index += 1) {
    const previous = matches[index - 1]!;
    const current = matches[index]!;
    if (current.start < previous.end) {
      throw new Error("replacement ranges overlap");
    }
  }

  let next = "";
  let cursor = 0;
  for (const match of matches) {
    next += content.slice(cursor, match.start) + match.newText;
    cursor = match.end;
  }
  return next + content.slice(cursor);
}

function findUniqueIndex(content: string, needle: string): number {
  const first = content.indexOf(needle);
  if (first < 0) {
    throw new Error(`old text not found: ${JSON.stringify(needle)}`);
  }
  const second = content.indexOf(needle, first + needle.length);
  if (second >= 0) {
    throw new Error(`old text is not unique: ${JSON.stringify(needle)}`);
  }
  return first;
}
