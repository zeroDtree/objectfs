import {
  deny,
  eexist,
  einval,
  eisdir,
  eloop,
  enoent,
  enotdir,
  enotempty,
} from "./errors.js";
import { basename, dirname, joinPath, normalizePath, resolveSymlinkTarget } from "./path.js";
import {
  defaultCapabilities,
  modeFor,
  type Capabilities,
  type ExecuteResult,
  type NodeKind,
  type NodeStat,
  type ObjectProvider,
  type RemoveOptions,
} from "./provider.js";
import {
  isActionNode,
  isCollectionNode,
  isJsonLeaf,
  isPlainObject,
  isRefNode,
  type ActionHandler,
  type SchemaValue,
} from "./schema.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_SYMLINK_DEPTH = 40;

interface FileNode {
  type: "file";
  value: string;
  logicalType: string;
  mediaType: string;
  writable: boolean;
  mtime: Date;
}

interface DirNode {
  type: "directory";
  dirKind: "root" | "object" | "collection";
  children: Map<string, MemNode>;
  createChild: boolean;
  deleteChild: boolean;
  renameChild: boolean;
  mtime: Date;
}

interface SymlinkNode {
  type: "symlink";
  target: string;
  mtime: Date;
}

interface ActionNodeMem {
  type: "executable";
  handler: ActionHandler;
  mtime: Date;
}

type MemNode = FileNode | DirNode | SymlinkNode | ActionNodeMem;

export class MemoryObjectProvider implements ObjectProvider {
  private readonly root: DirNode;

  constructor(tree: Record<string, SchemaValue> = {}) {
    this.root = {
      type: "directory",
      dirKind: "root",
      children: new Map(),
      createChild: false,
      deleteChild: false,
      renameChild: false,
      mtime: new Date(),
    };

    for (const [name, value] of Object.entries(tree)) {
      this.root.children.set(name, fromSchema(value));
    }
  }

  async stat(path: string): Promise<NodeStat> {
    const resolved = this.resolve(path, true);
    return this.toStat(resolved.path, resolved.node, false);
  }

  async lstat(path: string): Promise<NodeStat> {
    const resolved = this.resolve(path, false);
    return this.toStat(resolved.path, resolved.node, resolved.node.type === "symlink");
  }

  async list(path: string): Promise<string[]> {
    const { node } = this.resolve(path, true);
    if (node.type !== "directory") {
      throw enotdir(normalizePath(path), "scandir");
    }
    if (!this.capabilitiesOf(node).list) {
      throw deny("list", normalizePath(path), "list");
    }
    return [...node.children.keys()].sort();
  }

  async read(path: string): Promise<Uint8Array> {
    const { path: resolvedPath, node } = this.resolve(path, true);
    if (node.type === "directory") {
      throw eisdir(resolvedPath, "read");
    }
    if (node.type === "symlink") {
      throw einval(`cannot read symlink '${resolvedPath}'`);
    }
    if (!this.capabilitiesOf(node).read) {
      throw deny("read", resolvedPath, "read");
    }
    if (node.type === "executable") {
      return encoder.encode("");
    }
    return encoder.encode(node.value);
  }

  async write(path: string, data: Uint8Array): Promise<void> {
    const normalized = normalizePath(path);
    const existing = this.tryResolve(normalized, true);

    if (existing) {
      if (existing.node.type === "directory") {
        throw eisdir(existing.path, "write");
      }
      if (existing.node.type !== "file") {
        throw deny("write", existing.path, "write");
      }
      if (!existing.node.writable) {
        throw deny("write", existing.path, "write");
      }
      existing.node.value = decodeValue(existing.node, data);
      existing.node.mtime = new Date();
      return;
    }

    const parentPath = dirname(normalized);
    const name = basename(normalized);
    const parent = this.resolve(parentPath, true);
    if (parent.node.type !== "directory") {
      throw enotdir(parentPath, "write");
    }
    if (!parent.node.createChild) {
      throw deny("create child", parentPath, "createChild");
    }
    if (parent.node.children.has(name)) {
      throw eexist(normalized, "write");
    }

    parent.node.children.set(name, {
      type: "file",
      value: decoder.decode(data),
      logicalType: "string",
      mediaType: "text/plain",
      writable: true,
      mtime: new Date(),
    });
    parent.node.mtime = new Date();
  }

  async mkdir(path: string): Promise<void> {
    const normalized = normalizePath(path);
    if (normalized === "/") {
      throw eexist("/", "mkdir");
    }
    if (this.tryResolve(normalized, false)) {
      throw eexist(normalized, "mkdir");
    }

    const parentPath = dirname(normalized);
    const name = basename(normalized);
    const parent = this.resolve(parentPath, true);
    if (parent.node.type !== "directory") {
      throw enotdir(parentPath, "mkdir");
    }
    if (!parent.node.createChild) {
      throw deny(`create child '${name}' under`, parentPath, "createChild");
    }

    parent.node.children.set(name, emptyChild(parent.node.dirKind, name));
    parent.node.mtime = new Date();
  }

  async remove(path: string, options: RemoveOptions = {}): Promise<void> {
    const normalized = normalizePath(path);
    if (normalized === "/") {
      throw deny("remove", "/", "deleteChild");
    }

    const current = this.resolve(normalized, false);
    const parentPath = dirname(normalized);
    const name = basename(normalized);
    const parent = this.resolve(parentPath, true);
    if (parent.node.type !== "directory") {
      throw enotdir(parentPath, "remove");
    }
    if (!parent.node.deleteChild) {
      throw deny(`delete child '${name}' under`, parentPath, "deleteChild");
    }

    if (current.node.type === "directory" && current.node.children.size > 0 && !options.recursive) {
      throw enotempty(normalized);
    }

    parent.node.children.delete(name);
    parent.node.mtime = new Date();
  }

  async rename(from: string, to: string): Promise<void> {
    const source = normalizePath(from);
    const dest = normalizePath(to);
    if (source === "/" || dest === "/") {
      throw deny("rename", source, "renameChild");
    }
    if (source === dest) {
      return;
    }

    const sourceParentPath = dirname(source);
    const destParentPath = dirname(dest);
    const sourceName = basename(source);
    const destName = basename(dest);
    const sourceParent = this.resolve(sourceParentPath, true);
    const destParent = this.resolve(destParentPath, true);

    if (sourceParent.node.type !== "directory" || destParent.node.type !== "directory") {
      throw enotdir(sourceParentPath, "rename");
    }

    const node = sourceParent.node.children.get(sourceName);
    if (!node) {
      throw enoent(source, "rename");
    }

    if (sourceParentPath === destParentPath) {
      if (!sourceParent.node.renameChild) {
        throw deny(`rename child '${sourceName}' under`, sourceParentPath, "renameChild");
      }
    } else {
      if (!sourceParent.node.deleteChild) {
        throw deny(`move child '${sourceName}' out of`, sourceParentPath, "deleteChild");
      }
      if (!destParent.node.createChild) {
        throw deny(`move child '${destName}' into`, destParentPath, "createChild");
      }
    }

    if (destParent.node.children.has(destName)) {
      throw eexist(dest, "rename");
    }

    sourceParent.node.children.delete(sourceName);
    destParent.node.children.set(destName, node);
    sourceParent.node.mtime = new Date();
    destParent.node.mtime = new Date();
  }

  async readlink(path: string): Promise<string> {
    const { node } = this.resolve(path, false);
    if (node.type !== "symlink") {
      throw einval(`not a symlink, readlink '${normalizePath(path)}'`);
    }
    return node.target;
  }

  async symlink(target: string, path: string): Promise<void> {
    const normalized = normalizePath(path);
    if (this.tryResolve(normalized, false)) {
      throw eexist(normalized, "symlink");
    }
    const parentPath = dirname(normalized);
    const name = basename(normalized);
    const parent = this.resolve(parentPath, true);
    if (parent.node.type !== "directory") {
      throw enotdir(parentPath, "symlink");
    }
    if (!parent.node.createChild) {
      throw deny(`create child '${name}' under`, parentPath, "createChild");
    }
    parent.node.children.set(name, {
      type: "symlink",
      target,
      mtime: new Date(),
    });
    parent.node.mtime = new Date();
  }

  async execute(path: string, args: string[]): Promise<ExecuteResult> {
    const { path: resolvedPath, node } = this.resolve(path, true);
    if (node.type !== "executable") {
      throw deny("execute", resolvedPath, "execute");
    }
    const result = await node.handler(args);
    if (typeof result === "string") {
      return { stdout: result.endsWith("\n") ? result : `${result}\n`, stderr: "", exitCode: 0 };
    }
    return {
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      exitCode: result.exitCode ?? 0,
    };
  }

  listAllPaths(): string[] {
    const paths = ["/"];
    walk(this.root, "/", paths);
    return paths;
  }

  private resolve(path: string, follow: boolean): { path: string; node: MemNode } {
    const resolved = this.tryResolve(path, follow);
    if (!resolved) {
      throw enoent(normalizePath(path), follow ? "stat" : "lstat");
    }
    return resolved;
  }

  private tryResolve(
    path: string,
    follow: boolean,
  ): { path: string; node: MemNode } | undefined {
    const normalized = normalizePath(path);
    if (normalized === "/") {
      return { path: "/", node: this.root };
    }

    const parts = normalized.slice(1).split("/");
    let current: MemNode = this.root;
    let currentPath = "/";

    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i]!;
      if (current.type === "symlink") {
        const target = resolveSymlinkTarget(currentPath, current.target);
        const rest = parts.slice(i).join("/");
        return this.tryResolve(joinPath(target, rest), follow);
      }
      if (current.type !== "directory") {
        throw enotdir(currentPath, "lookup");
      }
      const child = current.children.get(part);
      if (!child) {
        return undefined;
      }
      current = child;
      currentPath = joinPath(currentPath, part);
    }

    if (follow && current.type === "symlink") {
      return this.follow(currentPath, current, 0);
    }

    return { path: currentPath, node: current };
  }

  private follow(
    path: string,
    node: SymlinkNode,
    depth: number,
  ): { path: string; node: MemNode } {
    if (depth >= MAX_SYMLINK_DEPTH) {
      throw eloop(path);
    }
    const target = resolveSymlinkTarget(path, node.target);
    const resolved = this.resolve(target, false);
    if (resolved.node.type === "symlink") {
      return this.follow(resolved.path, resolved.node, depth + 1);
    }
    return resolved;
  }

  private toStat(path: string, node: MemNode, asSymlink: boolean): NodeStat {
    const kind: NodeKind = asSymlink ? "symlink" : node.type === "directory" ? "directory" : node.type === "executable" ? "executable" : node.type === "symlink" ? "symlink" : "file";
    const capabilities = this.capabilitiesOf(node, asSymlink);
    const name = path === "/" ? "/" : basename(path);
    const size =
      node.type === "file"
        ? encoder.encode(node.value).length
        : node.type === "symlink"
          ? encoder.encode(node.target).length
          : 0;

    const stat: NodeStat = {
      path,
      name,
      kind,
      identity: path,
      traversable: kind === "directory",
      leaf: kind !== "directory",
      capabilities,
      size,
      mtime: node.mtime,
      mode: modeFor(kind, capabilities),
    };

    if (node.type === "file") {
      stat.logicalType = node.logicalType;
      stat.mediaType = node.mediaType;
    }
    if (asSymlink && node.type === "symlink") {
      stat.target = node.target;
      stat.logicalType = "symlink";
    }
    if (node.type === "executable") {
      stat.logicalType = "action";
      stat.mediaType = "application/x-objectfs-action";
    }
    if (node.type === "directory") {
      stat.logicalType = node.dirKind;
    }

    return stat;
  }

  private capabilitiesOf(node: MemNode, asSymlink = false): Capabilities {
    if (asSymlink || node.type === "symlink") {
      return defaultCapabilities({ read: true, write: false });
    }
    if (node.type === "directory") {
      return defaultCapabilities({
        read: true,
        write: false,
        execute: true,
        list: true,
        createChild: node.createChild,
        deleteChild: node.deleteChild,
        renameChild: node.renameChild,
      });
    }
    if (node.type === "executable") {
      return defaultCapabilities({ read: true, execute: true });
    }
    return defaultCapabilities({
      read: true,
      write: node.writable,
    });
  }
}

function decodeValue(node: FileNode, data: Uint8Array): string {
  const text = decoder.decode(data).replace(/\n$/, "");
  if (node.logicalType === "number") {
    const value = Number(text);
    if (!Number.isFinite(value)) {
      throw einval(`cannot write non-number to numeric attribute`);
    }
    return String(value);
  }
  if (node.logicalType === "boolean") {
    if (text !== "true" && text !== "false") {
      throw einval(`cannot write non-boolean to boolean attribute`);
    }
    return text;
  }
  if (node.mediaType === "application/json") {
    try {
      JSON.parse(text);
    } catch {
      throw einval(`cannot write invalid JSON to '${node.mediaType}' attribute`);
    }
  }
  return decoder.decode(data);
}

function emptyChild(parentKind: DirNode["dirKind"], name: string): MemNode {
  if (parentKind === "collection") {
    return fromSchema({ name });
  }
  return {
    type: "directory",
    dirKind: "object",
    children: new Map(),
    createChild: false,
    deleteChild: false,
    renameChild: false,
    mtime: new Date(),
  };
}

function fromSchema(value: SchemaValue): MemNode {
  if (isJsonLeaf(value)) {
    return {
      type: "file",
      value: withTrailingNewline(value.$json),
      logicalType: "string",
      mediaType: "application/json",
      writable: value.writable ?? true,
      mtime: new Date(),
    };
  }
  if (isRefNode(value)) {
    return { type: "symlink", target: value.$ref, mtime: new Date() };
  }
  if (isActionNode(value)) {
    return { type: "executable", handler: value.$action, mtime: new Date() };
  }
  if (isCollectionNode(value)) {
    const children = new Map<string, MemNode>();
    for (const [name, child] of Object.entries(value.$collection)) {
      children.set(name, fromSchema(child));
    }
    return {
      type: "directory",
      dirKind: "collection",
      children,
      createChild: value.create ?? true,
      deleteChild: value.delete ?? true,
      renameChild: value.rename ?? true,
      mtime: new Date(),
    };
  }
  if (Array.isArray(value)) {
    const items: Record<string, SchemaValue> = {};
    value.forEach((item, index) => {
      const id =
        isPlainObject(item) && typeof item.id === "string" ? item.id : String(index);
      items[id] = item;
    });
    return fromSchema({ $collection: items });
  }
  if (isPlainObject(value)) {
    const children = new Map<string, MemNode>();
    for (const [name, child] of Object.entries(value)) {
      children.set(name, fromSchema(child));
    }
    return {
      type: "directory",
      dirKind: "object",
      children,
      createChild: false,
      deleteChild: false,
      renameChild: false,
      mtime: new Date(),
    };
  }

  const logicalType =
    value === null ? "null" : typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
  return {
    type: "file",
    value: withTrailingNewline(value === null ? "" : String(value)),
    logicalType,
    mediaType: "text/plain",
    writable: true,
    mtime: new Date(),
  };
}

function withTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function walk(node: DirNode, path: string, paths: string[]): void {
  for (const [name, child] of node.children) {
    const childPath = joinPath(path, name);
    paths.push(childPath);
    if (child.type === "directory") {
      walk(child, childPath, paths);
    }
  }
}
