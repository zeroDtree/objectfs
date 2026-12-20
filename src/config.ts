import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { NetworkConfig } from "just-bash";

export type HttpMethod =
  | "GET"
  | "HEAD"
  | "POST"
  | "PUT"
  | "DELETE"
  | "PATCH"
  | "OPTIONS";

export interface ObjectFsCommandPolicy {
  python: boolean;
  javascript: boolean;
  network: boolean;
}

export interface ObjectFsNetworkPolicy {
  allowedUrlPrefixes: string[];
  allowedMethods: HttpMethod[];
}

export interface ObjectFsConfig {
  commands: ObjectFsCommandPolicy;
  network: ObjectFsNetworkPolicy;
}

export const DEFAULT_CONFIG_PATH = "objectfs.config.json";

export const defaultConfig: ObjectFsConfig = {
  commands: {
    python: false,
    javascript: false,
    network: false,
  },
  network: {
    allowedUrlPrefixes: [],
    allowedMethods: ["GET", "HEAD"],
  },
};

export async function loadConfig(
  path = DEFAULT_CONFIG_PATH,
): Promise<ObjectFsConfig> {
  try {
    const raw = await readFile(resolve(path), "utf8");
    return parseConfig(JSON.parse(raw) as unknown);
  } catch (error) {
    if (isNotFound(error)) {
      return cloneConfig(defaultConfig);
    }
    throw error;
  }
}

export function parseConfig(value: unknown): ObjectFsConfig {
  if (value === undefined || value === null) {
    return cloneConfig(defaultConfig);
  }
  if (!isRecord(value)) {
    throw new Error("objectfs config must be an object");
  }

  const commands = isRecord(value.commands) ? value.commands : {};
  const network = isRecord(value.network) ? value.network : {};

  const config: ObjectFsConfig = {
    commands: {
      python: readBoolean(commands.python, defaultConfig.commands.python, "commands.python"),
      javascript: readBoolean(
        commands.javascript,
        defaultConfig.commands.javascript,
        "commands.javascript",
      ),
      network: readBoolean(commands.network, defaultConfig.commands.network, "commands.network"),
    },
    network: {
      allowedUrlPrefixes: readStringArray(
        network.allowedUrlPrefixes,
        defaultConfig.network.allowedUrlPrefixes,
        "network.allowedUrlPrefixes",
      ),
      allowedMethods: readMethods(
        network.allowedMethods,
        defaultConfig.network.allowedMethods,
      ),
    },
  };

  assertConfig(config);
  return config;
}

export function assertConfig(config: ObjectFsConfig): void {
  if (config.commands.network && config.network.allowedUrlPrefixes.length === 0) {
    throw new Error(
      "network is enabled but network.allowedUrlPrefixes is empty",
    );
  }
}

export function toBashNetwork(config: ObjectFsConfig): NetworkConfig | undefined {
  if (!config.commands.network) {
    return undefined;
  }
  return {
    allowedUrlPrefixes: config.network.allowedUrlPrefixes,
    allowedMethods: config.network.allowedMethods,
  };
}

function cloneConfig(config: ObjectFsConfig): ObjectFsConfig {
  return {
    commands: { ...config.commands },
    network: {
      allowedUrlPrefixes: [...config.network.allowedUrlPrefixes],
      allowedMethods: [...config.network.allowedMethods],
    },
  };
}

function readBoolean(
  value: unknown,
  fallback: boolean,
  field: string,
): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "boolean") {
    throw new Error(`${field} must be a boolean`);
  }
  return value;
}

function readStringArray(
  value: unknown,
  fallback: string[],
  field: string,
): string[] {
  if (value === undefined) {
    return [...fallback];
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(`${field} must be an array of strings`);
  }
  return [...value];
}

function readMethods(value: unknown, fallback: HttpMethod[]): HttpMethod[] {
  if (value === undefined) {
    return [...fallback];
  }
  const allowed: HttpMethod[] = [
    "GET",
    "HEAD",
    "POST",
    "PUT",
    "DELETE",
    "PATCH",
    "OPTIONS",
  ];
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || !allowed.includes(item as HttpMethod))
  ) {
    throw new Error("network.allowedMethods must be an array of HTTP methods");
  }
  return [...(value as HttpMethod[])];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
  return isRecord(error) && error.code === "ENOENT";
}
