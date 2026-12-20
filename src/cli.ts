#!/usr/bin/env node
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import { companyTree } from "../examples/company.js";
import { loadConfig } from "./config.js";
import { createRuntime } from "./runtime.js";

async function main(argv: string[]): Promise<number> {
  const runtime = await createRuntime({
    tree: companyTree,
    cwd: "/",
    config: await loadConfig(),
  });
  const command = readCommandFlag(argv);

  if (command !== undefined) {
    const result = await runtime.exec(command);
    if (result.stdout) {
      stdout.write(result.stdout);
    }
    if (result.stderr) {
      stdout.write(result.stderr);
    }
    return result.exitCode;
  }

  stdout.write("ObjectFS. Type help for commands, exit to quit.\n");
  const rl = createInterface({ input: stdin, output: stdout });

  try {
    while (true) {
      const line = (await rl.question(`objectfs:${runtime.cwd}$ `)).trim();
      if (!line) {
        continue;
      }
      if (line === "exit" || line === "quit") {
        break;
      }
      const result = await runtime.exec(line);
      if (result.stdout) {
        stdout.write(result.stdout);
      }
      if (result.stderr) {
        stdout.write(result.stderr);
      }
    }
  } finally {
    rl.close();
  }

  return 0;
}

function readCommandFlag(argv: string[]): string | undefined {
  const index = argv.findIndex((arg) => arg === "-c" || arg === "--command");
  if (index >= 0) {
    return argv[index + 1];
  }
  return undefined;
}

const exitCode = await main(process.argv.slice(2));
process.exit(exitCode);
