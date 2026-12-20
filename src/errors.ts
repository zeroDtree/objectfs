export class FsError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "FsError";
    this.code = code;
  }
}

export function enoent(path: string, operation: string): FsError {
  return new FsError("ENOENT", `no such file or directory, ${operation} '${path}'`);
}

export function enotdir(path: string, operation: string): FsError {
  return new FsError("ENOTDIR", `not a directory, ${operation} '${path}'`);
}

export function eisdir(path: string, operation: string): FsError {
  return new FsError("EISDIR", `illegal operation on a directory, ${operation} '${path}'`);
}

export function eexist(path: string, operation: string): FsError {
  return new FsError("EEXIST", `file already exists, ${operation} '${path}'`);
}

export function enotempty(path: string): FsError {
  return new FsError("ENOTEMPTY", `directory not empty, rmdir '${path}'`);
}

export function einval(message: string): FsError {
  return new FsError("EINVAL", message);
}

export function eacces(message: string): FsError {
  return new FsError("EACCES", message);
}

export function eperm(message: string): FsError {
  return new FsError("EPERM", message);
}

export function eloop(path: string): FsError {
  return new FsError("ELOOP", `too many levels of symbolic links, '${path}'`);
}

export function erofs(path: string, operation: string): FsError {
  return new FsError("EROFS", `read-only filesystem, ${operation} '${path}'`);
}

export function deny(
  operation: string,
  path: string,
  capability: string,
): FsError {
  return eacces(`cannot ${operation} '${path}': ${capability}=false`);
}
