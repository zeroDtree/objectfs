import { Bash, MountableFs, type BashExecResult } from "just-bash";
import { ObjectFsAdapter } from "./adapter.js";
import { CapsFs } from "./caps-fs.js";
import { capsCommand } from "./commands/caps.js";
import { editCommand } from "./commands/edit.js";
import { runCommand } from "./commands/run.js";
import { MemoryObjectProvider } from "./memory-provider.js";
import type { ObjectProvider } from "./provider.js";
import type { SchemaValue } from "./schema.js";

export interface ObjectFsRuntimeOptions {
  provider?: ObjectProvider;
  tree?: Record<string, SchemaValue>;
  cwd?: string;
}

export class ObjectFsRuntime {
  readonly provider: ObjectProvider;
  readonly objects: ObjectFsAdapter;
  readonly caps: CapsFs;
  readonly fs: MountableFs;
  readonly bash: Bash;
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
    this.bash = new Bash({
      fs: this.fs,
      cwd: this.cwd,
      customCommands: [capsCommand(this.objects), editCommand, runCommand(this.objects)],
    });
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
}

export async function createRuntime(
  options: ObjectFsRuntimeOptions = {},
): Promise<ObjectFsRuntime> {
  const runtime = new ObjectFsRuntime(options);
  await runtime.ready();
  return runtime;
}
