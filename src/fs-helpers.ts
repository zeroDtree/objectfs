import type { BufferEncoding, FileContent } from "just-bash";

export interface ReadFileOptions {
  encoding?: BufferEncoding | null;
}

export interface WriteFileOptions {
  encoding?: BufferEncoding;
}

export interface DirentEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function decodeFile(
  bytes: Uint8Array,
  options?: ReadFileOptions | BufferEncoding,
): string {
  const encoding = encodingOf(options) ?? "utf8";
  if (encoding === "utf8" || encoding === "utf-8") {
    return decoder.decode(bytes);
  }
  return Buffer.from(bytes).toString(encoding);
}

export function encodeFile(
  content: FileContent,
  options?: WriteFileOptions | BufferEncoding,
): Uint8Array {
  if (typeof content !== "string") {
    return content;
  }
  const encoding = encodingOf(options) ?? "utf8";
  if (encoding === "utf8" || encoding === "utf-8") {
    return encoder.encode(content);
  }
  return new Uint8Array(Buffer.from(content, encoding));
}

export function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && error.message.startsWith(`${code}:`);
}

function encodingOf(
  options?: ReadFileOptions | WriteFileOptions | BufferEncoding,
): BufferEncoding | undefined {
  if (!options) {
    return undefined;
  }
  if (typeof options === "string") {
    return options;
  }
  return options.encoding || undefined;
}
