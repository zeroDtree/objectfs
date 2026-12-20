import type {
  BufferEncoding,
  CpOptions,
  CreateExclusiveOptions,
  FsStat,
  IFileSystem,
  MkdirOptions,
  RmOptions,
} from "just-bash";
import type { ObjectFsAdapter } from "./adapter.js";
import { eisdir, enoent, enotdir, erofs } from "./errors.js";
import {
  decodeFile,
  isCode,
  type DirentEntry,
  type ReadFileOptions,
} from "./fs-helpers.js";
import { basename, dirname, joinPath, normalizePath, resolvePath } from "./path.js";
import type { NodeStat } from "./provider.js";

const STAT_NAME = ".stat";
const encoder = new TextEncoder();

type CapsEntry =
  | { type: "directory"; objectPath: string; stat: NodeStat }
  | { type: "file"; objectPath: string; stat: NodeStat; content: string };

export class CapsFs implements IFileSystem {
  private pathCache: string[] = ["/", `/${STAT_NAME}`];

  constructor(private readonly objects: ObjectFsAdapter) {}

  async refresh(): Promise<void> {
    this.pathCache = await this.collectPaths();
  }

  async readFile(
    path: string,
    options?: ReadFileOptions | BufferEncoding,
  ): Promise<string> {
    return decodeFile(await this.readFileBuffer(path), options);
  }

  async readFileBuffer(path: string): Promise<Uint8Array> {
    const entry = await this.resolve(path);
    if (entry.type === "directory") {
      throw eisdir(normalizePath(path), "read");
    }
    return encoder.encode(entry.content);
  }

  async writeFile(path: string): Promise<void> {
    throw erofs(normalizePath(path), "write");
  }

  async appendFile(path: string): Promise<void> {
    throw erofs(normalizePath(path), "append");
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.resolve(path);
      return true;
    } catch (error) {
      if (isCode(error, "ENOENT")) {
        return false;
      }
      throw error;
    }
  }

  async stat(path: string): Promise<FsStat> {
    return this.toFsStat(await this.resolve(path));
  }

  async mkdir(path: string, _options?: MkdirOptions): Promise<void> {
    throw erofs(normalizePath(path), "mkdir");
  }

  async createExclusive(
    path: string,
    _options: CreateExclusiveOptions,
  ): Promise<void> {
    throw erofs(normalizePath(path), "create");
  }

  async readdir(path: string): Promise<string[]> {
    const entry = await this.resolve(path);
    if (entry.type !== "directory") {
      throw enotdir(normalizePath(path), "scandir");
    }
    const names = (await this.objects.provider.list(entry.objectPath)).filter(
      (name) => name !== STAT_NAME,
    );
    return [STAT_NAME, ...names].sort();
  }

  async readdirWithFileTypes(path: string): Promise<DirentEntry[]> {
    const names = await this.readdir(path);
    const entries: DirentEntry[] = [];
    for (const name of names) {
      const child = await this.resolve(joinPath(normalizePath(path), name));
      entries.push({
        name,
        isFile: child.type === "file",
        isDirectory: child.type === "directory",
        isSymbolicLink: false,
      });
    }
    return entries;
  }

  async rm(path: string, _options?: RmOptions): Promise<void> {
    throw erofs(normalizePath(path), "rm");
  }

  async cp(src: string, _dest: string, _options?: CpOptions): Promise<void> {
    throw erofs(normalizePath(src), "cp");
  }

  async mv(src: string, _dest: string): Promise<void> {
    throw erofs(normalizePath(src), "mv");
  }

  resolvePath(base: string, path: string): string {
    return resolvePath(base, path);
  }

  getAllPaths(): string[] {
    return this.pathCache;
  }

  async chmod(path: string, _mode: number): Promise<void> {
    throw erofs(normalizePath(path), "chmod");
  }

  async symlink(_target: string, linkPath: string): Promise<void> {
    throw erofs(normalizePath(linkPath), "symlink");
  }

  async link(_existingPath: string, newPath: string): Promise<void> {
    throw erofs(normalizePath(newPath), "link");
  }

  async readlink(path: string): Promise<string> {
    throw new Error(`EINVAL: not a symlink, readlink '${normalizePath(path)}'`);
  }

  async lstat(path: string): Promise<FsStat> {
    return this.stat(path);
  }

  async realpath(path: string): Promise<string> {
    await this.resolve(path);
    return normalizePath(path);
  }

  async utimes(path: string, _atime: Date, _mtime: Date): Promise<void> {
    throw erofs(normalizePath(path), "utimes");
  }

  private async resolve(path: string): Promise<CapsEntry> {
    const normalized = normalizePath(path);
    if (basename(normalized) === STAT_NAME) {
      const objectPath = dirname(normalized);
      const stat = await this.objectStat(objectPath);
      if (stat.kind !== "directory") {
        throw enoent(normalized, "stat");
      }
      return {
        type: "file",
        objectPath,
        stat,
        content: serializeStat(stat),
      };
    }

    const stat = await this.objectStat(normalized);
    if (stat.kind === "directory") {
      return { type: "directory", objectPath: normalized, stat };
    }
    return {
      type: "file",
      objectPath: normalized,
      stat,
      content: serializeStat(stat),
    };
  }

  private async objectStat(path: string): Promise<NodeStat> {
    try {
      return await this.objects.nodeStat(path, false);
    } catch (error) {
      if (isCode(error, "ENOENT")) {
        throw enoent(path, "stat");
      }
      throw error;
    }
  }

  private toFsStat(entry: CapsEntry): FsStat {
    const contentSize =
      entry.type === "file" ? encoder.encode(entry.content).length : 0;
    return {
      isFile: entry.type === "file",
      isDirectory: entry.type === "directory",
      isSymbolicLink: false,
      mode: entry.type === "directory" ? 0o555 : 0o444,
      size: contentSize,
      mtime: entry.stat.mtime,
      identity: `caps:${entry.objectPath}${entry.type === "file" && entry.stat.kind === "directory" ? `/${STAT_NAME}` : ""}`,
    };
  }

  private async collectPaths(): Promise<string[]> {
    const paths = ["/", `/${STAT_NAME}`];
    await this.walk("/", paths);
    return paths;
  }

  private async walk(objectPath: string, paths: string[]): Promise<void> {
    const names = await this.objects.provider.list(objectPath);
    for (const name of names) {
      if (name === STAT_NAME) {
        continue;
      }
      const childPath = joinPath(objectPath, name);
      paths.push(childPath);
      const stat = await this.objects.nodeStat(childPath, false);
      if (stat.kind === "directory") {
        paths.push(joinPath(childPath, STAT_NAME));
        await this.walk(childPath, paths);
      }
    }
  }
}

export function serializeStat(stat: NodeStat): string {
  const payload: Record<string, unknown> = {
    path: stat.path,
    kind: stat.kind,
    logicalType: stat.logicalType ?? null,
    mediaType: stat.mediaType ?? null,
    leaf: stat.leaf,
    traversable: stat.traversable,
    capabilities: stat.capabilities,
  };
  if (stat.target) {
    payload.target = stat.target;
  }
  return `${JSON.stringify(payload, null, 2)}\n`;
}
