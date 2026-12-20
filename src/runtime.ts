import { Bash, MountableFs, type BashExecResult, type BashOptions } from "just-bash";
import { ObjectFsAdapter } from "./adapter.js";
import { CapsFs } from "./caps-fs.js";
import { capsCommand } from "./commands/caps.js";
import { chmodCommand } from "./commands/chmod.js";
import { editCommand } from "./commands/edit.js";
import { runCommand } from "./commands/run.js";
import {
  assertConfig,
  defaultConfig,
  parseConfig,
  toBashNetwork,
  type ObjectFsConfig,
} from "./config.js";
import { MemoryObjectProvider } from "./memory-provider.js";
import type { ObjectProvider } from "./provider.js";
import type { SchemaValue } from "./schema.js";

export interface ObjectFsRuntimeOptions {
  provider?: ObjectProvider;
  tree?: Record<string, SchemaValue>;
  cwd?: string;
  config?: ObjectFsConfig;
}

export class ObjectFsRuntime {
  readonly provider: ObjectProvider;
  readonly objects: ObjectFsAdapter;
  readonly caps: CapsFs;
  readonly fs: MountableFs;
  readonly bash: Bash;
  readonly config: ObjectFsConfig;
  cwd: string;

  constructor(options: ObjectFsRuntimeOptions = {}) {
    this.provider = options.provider ?? new MemoryObjectProvider(options.tree ?? {});
    this.objects = new ObjectFsAdapter(this.provider);
    this.caps = new CapsFs(this.objects);
    this.objects.onRefresh(() => this.caps.refresh());
    this.fs = new MountableFs({
      base: this.objects,
      mounts: [{ mountPoint: "/.caps", filesystem: this.caps }],
    });
    this.cwd = options.cwd ?? "/";
    this.config = options.config ? parseConfig(options.config) : parseConfig(defaultConfig);
    this.bash = new Bash(this.bashOptions());
  }

  async ready(): Promise<void> {
    await this.objects.refresh();
  }

  async exec(command: string): Promise<BashExecResult> {
    const result = await this.bash.exec(command, { cwd: this.cwd });
    const next = result.env.PWD;
    if (next) {
      this.cwd = next;
    }
    return result;
  }

  private bashOptions(): BashOptions {
    assertConfig(this.config);
    const options: BashOptions = {
      fs: this.fs,
      cwd: this.cwd,
      customCommands: [
        capsCommand(this.objects),
        chmodCommand,
        editCommand,
        runCommand(this.objects),
      ],
    };
    if (this.config.commands.python) {
      options.python = true;
    }
    if (this.config.commands.javascript) {
      options.javascript = true;
    }
    const network = toBashNetwork(this.config);
    if (network) {
      options.network = network;
    }
    return options;
  }
}

export async function createRuntime(
  options: ObjectFsRuntimeOptions = {},
): Promise<ObjectFsRuntime> {
  const runtime = new ObjectFsRuntime(options);
  await runtime.ready();
  return runtime;
}
