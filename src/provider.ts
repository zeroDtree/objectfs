export type NodeKind = "file" | "directory" | "symlink" | "executable";

export interface Capabilities {
  read: boolean;
  write: boolean;
  execute: boolean;
  list: boolean;
  createChild: boolean;
  deleteChild: boolean;
  renameChild: boolean;
}

export interface NodeStat {
  path: string;
  name: string;
  kind: NodeKind;
  identity?: string;
  logicalType?: string;
  mediaType?: string;
  traversable: boolean;
  leaf: boolean;
  capabilities: Capabilities;
  size: number;
  mtime: Date;
  mode: number;
  target?: string;
}

export interface RemoveOptions {
  recursive?: boolean;
}

export interface ExecuteResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface ObjectProvider {
  stat(path: string): Promise<NodeStat>;
  lstat(path: string): Promise<NodeStat>;
  list(path: string): Promise<string[]>;
  read(path: string): Promise<Uint8Array>;
  write(path: string, data: Uint8Array): Promise<void>;
  mkdir(path: string): Promise<void>;
  remove(path: string, options?: RemoveOptions): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  readlink(path: string): Promise<string>;
  symlink(target: string, path: string): Promise<void>;
  execute?(path: string, args: string[]): Promise<ExecuteResult>;
  listAllPaths?(): string[];
}

export const FILE_MODE_READ = 0o444;
export const FILE_MODE_WRITE = 0o644;
export const DIR_MODE_READ = 0o555;
export const DIR_MODE_WRITE = 0o755;
export const EXEC_MODE = 0o755;
export const SYMLINK_MODE = 0o777;

export function defaultCapabilities(
  overrides: Partial<Capabilities> = {},
): Capabilities {
  return {
    read: true,
    write: false,
    execute: false,
    list: false,
    createChild: false,
    deleteChild: false,
    renameChild: false,
    ...overrides,
  };
}

export function modeFor(kind: NodeKind, capabilities: Capabilities): number {
  if (kind === "symlink") {
    return SYMLINK_MODE;
  }
  if (kind === "directory") {
    return capabilities.createChild || capabilities.deleteChild || capabilities.renameChild
      ? DIR_MODE_WRITE
      : DIR_MODE_READ;
  }
  if (kind === "executable") {
    return EXEC_MODE;
  }
  return capabilities.write ? FILE_MODE_WRITE : FILE_MODE_READ;
}
