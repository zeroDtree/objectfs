import type {
  BufferEncoding,
  CpOptions,
  CreateExclusiveOptions,
  FileContent,
  FsStat,
  IFileSystem,
  MkdirOptions,
  RmOptions,
} from "just-bash";
import { eexist, einval, eperm } from "./errors.js";
import {
  decodeFile,
  encodeFile,
  isCode,
  type DirentEntry,
  type ReadFileOptions,
  type WriteFileOptions,
} from "./fs-helpers.js";
import { basename, dirname, joinPath, normalizePath, resolvePath } from "./path.js";
import type { NodeStat, ObjectProvider } from "./provider.js";

export class ObjectFsAdapter implements IFileSystem {
  private pathCache: string[] = ["/"];
  private readonly refreshListeners: Array<() => Promise<void>> = [];

  constructor(readonly provider: ObjectProvider) {}

  onRefresh(listener: () => Promise<void>): void {
    this.refreshListeners.push(listener);
  }

  async refresh(): Promise<void> {
    if (this.provider.listAllPaths) {
      this.pathCache = this.provider.listAllPaths();
    } else {
      this.pathCache = await walkProvider(this.provider, "/");
    }
    for (const listener of this.refreshListeners) {
      await listener();
    }
  }

  async nodeStat(path: string, follow = true): Promise<NodeStat> {
    return follow ? this.provider.stat(path) : this.provider.lstat(path);
  }

  async readFile(
    path: string,
    options?: ReadFileOptions | BufferEncoding,
  ): Promise<string> {
    return decodeFile(await this.readFileBuffer(path), options);
  }

  async readFileBuffer(path: string): Promise<Uint8Array> {
    return this.provider.read(path);
  }

  async writeFile(
    path: string,
    content: FileContent,
    options?: WriteFileOptions | BufferEncoding,
  ): Promise<void> {
    await this.provider.write(path, encodeFile(content, options));
    await this.refresh();
  }

  async appendFile(
    path: string,
    content: FileContent,
    options?: WriteFileOptions | BufferEncoding,
  ): Promise<void> {
    const extra = encodeFile(content, options);
    const current = (await this.exists(path))
      ? Buffer.from(await this.readFileBuffer(path))
      : Buffer.alloc(0);
    await this.writeFile(path, Buffer.concat([current, Buffer.from(extra)]));
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.provider.lstat(path);
      return true;
    } catch (error) {
      if (isCode(error, "ENOENT")) {
        return false;
      }
      throw error;
    }
  }

  async stat(path: string): Promise<FsStat> {
    return toFsStat(await this.provider.stat(path), false);
  }

  async mkdir(path: string, options?: MkdirOptions): Promise<void> {
    const normalized = normalizePath(path);
    if (options?.recursive) {
      await this.mkdirRecursive(normalized);
      await this.refresh();
      return;
    }
    await this.provider.mkdir(normalized);
    await this.refresh();
  }

  async createExclusive(
    path: string,
    options: CreateExclusiveOptions,
  ): Promise<void> {
    if (await this.exists(path)) {
      throw eexist(normalizePath(path), "create");
    }
    if (options.directory) {
      await this.mkdir(path);
      return;
    }
    await this.writeFile(path, "");
  }

  async readdir(path: string): Promise<string[]> {
    return this.provider.list(path);
  }

  async readdirWithFileTypes(path: string): Promise<DirentEntry[]> {
    const names = await this.readdir(path);
    const entries: DirentEntry[] = [];
    for (const name of names) {
      const child = await this.provider.lstat(joinPath(normalizePath(path), name));
      entries.push({
        name,
        isFile: child.kind === "file" || child.kind === "executable",
        isDirectory: child.kind === "directory",
        isSymbolicLink: child.kind === "symlink",
      });
    }
    return entries;
  }

  async rm(path: string, options?: RmOptions): Promise<void> {
    try {
      await this.provider.remove(normalizePath(path), {
        recursive: options?.recursive === true,
      });
    } catch (error) {
      if (options?.force && isCode(error, "ENOENT")) {
        return;
      }
      throw error;
    }
    await this.refresh();
  }

  async cp(src: string, dest: string, options?: CpOptions): Promise<void> {
    const source = await this.provider.stat(src);
    if (source.kind === "directory") {
      if (!options?.recursive) {
        throw einval(`cannot copy directory '${normalizePath(src)}' without recursive`);
      }
      await this.copyDirectory(source.path, await this.resolveDest(src, dest));
      await this.refresh();
      return;
    }
    const target = await this.resolveDest(src, dest);
    await this.writeFile(target, await this.readFileBuffer(src));
  }

  async mv(src: string, dest: string): Promise<void> {
    await this.provider.rename(normalizePath(src), await this.resolveDest(src, dest));
    await this.refresh();
  }

  resolvePath(base: string, path: string): string {
    return resolvePath(base, path);
  }

  getAllPaths(): string[] {
    return this.pathCache;
  }

  async chmod(path: string, _mode: number): Promise<void> {
    const stat = await this.provider.lstat(path);
    throw eperm(chmodHint(stat.path, stat.kind === "directory"));
  }

  async symlink(target: string, linkPath: string): Promise<void> {
    await this.provider.symlink(target, linkPath);
    await this.refresh();
  }

  async link(_existingPath: string, newPath: string): Promise<void> {
    throw eperm(`hard links are not supported '${normalizePath(newPath)}'`);
  }

  async readlink(path: string): Promise<string> {
    return this.provider.readlink(path);
  }

  async lstat(path: string): Promise<FsStat> {
    const stat = await this.provider.lstat(path);
    return toFsStat(stat, stat.kind === "symlink");
  }

  async realpath(path: string): Promise<string> {
    const stat = await this.provider.stat(path);
    return stat.path;
  }

  async utimes(path: string, _atime: Date, _mtime: Date): Promise<void> {
    await this.provider.lstat(path);
  }

  private async mkdirRecursive(path: string): Promise<void> {
    if (path === "/") {
      return;
    }
    if (await this.exists(path)) {
      const stat = await this.provider.stat(path);
      if (stat.kind !== "directory") {
        throw eexist(path, "mkdir");
      }
      return;
    }
    await this.mkdirRecursive(dirname(path));
    await this.mkdir(path);
  }

  private async resolveDest(src: string, dest: string): Promise<string> {
    const destPath = normalizePath(dest);
    if (await this.exists(destPath)) {
      const stat = await this.provider.stat(destPath);
      if (stat.kind === "directory") {
        return joinPath(destPath, basename(src));
      }
    }
    return destPath;
  }

  private async copyDirectory(src: string, dest: string): Promise<void> {
    if (!(await this.exists(dest))) {
      await this.mkdir(dest);
    }
    const names = await this.provider.list(src);
    for (const name of names) {
      const from = joinPath(src, name);
      const to = joinPath(dest, name);
      const stat = await this.provider.lstat(from);
      if (stat.kind === "directory") {
        await this.copyDirectory(from, to);
      } else if (stat.kind === "symlink") {
        await this.symlink(await this.provider.readlink(from), to);
      } else {
        await this.writeFile(to, await this.provider.read(from));
      }
    }
  }
}

function chmodHint(path: string, directory: boolean): string {
  const capsPath =
    path === "/"
      ? "/.caps/.stat"
      : directory
        ? `/.caps${path}/.stat`
        : `/.caps${path}`;
  return [
    `chmod is not supported for object nodes '${path}'`,
    "ObjectFS uses capabilities instead of Unix modes.",
    `Inspect them with: caps ${path}`,
    `Or: cat ${capsPath}`,
  ].join("\n");
}

function toFsStat(stat: NodeStat, asSymlink: boolean): FsStat {
  return {
    isFile: !asSymlink && (stat.kind === "file" || stat.kind === "executable"),
    isDirectory: !asSymlink && stat.kind === "directory",
    isSymbolicLink: asSymlink || stat.kind === "symlink",
    mode: stat.mode,
    size: stat.size,
    mtime: stat.mtime,
    identity: stat.identity ?? stat.path,
  };
}

async function walkProvider(provider: ObjectProvider, path: string): Promise<string[]> {
  const paths = [path];
  const stat = await provider.lstat(path);
  if (stat.kind !== "directory") {
    return paths;
  }
  const names = await provider.list(path);
  for (const name of names) {
    const child = joinPath(path, name);
    paths.push(...(await walkProvider(provider, child)));
  }
  return paths;
}
