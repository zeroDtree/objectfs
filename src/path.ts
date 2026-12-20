export function normalizePath(path: string): string {
  if (!path || path === "/") {
    return "/";
  }

  const parts = path.split("/");
  const stack: string[] = [];

  for (const part of parts) {
    if (!part || part === ".") {
      continue;
    }
    if (part === "..") {
      stack.pop();
      continue;
    }
    stack.push(part);
  }

  return `/${stack.join("/")}`;
}

export function resolvePath(base: string, path: string): string {
  if (!path) {
    return normalizePath(base);
  }
  if (path.startsWith("/")) {
    return normalizePath(path);
  }
  return normalizePath(`${base}/${path}`);
}

export function dirname(path: string): string {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return "/";
  }
  const index = normalized.lastIndexOf("/");
  return index <= 0 ? "/" : normalized.slice(0, index);
}

export function basename(path: string): string {
  const normalized = normalizePath(path);
  if (normalized === "/") {
    return "/";
  }
  return normalized.slice(normalized.lastIndexOf("/") + 1);
}

export function joinPath(parent: string, child: string): string {
  if (parent === "/") {
    return normalizePath(`/${child}`);
  }
  return normalizePath(`${parent}/${child}`);
}

export function resolveSymlinkTarget(linkPath: string, target: string): string {
  if (target.startsWith("/")) {
    return normalizePath(target);
  }
  return resolvePath(dirname(linkPath), target);
}
