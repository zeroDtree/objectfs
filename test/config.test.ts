import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { companyTree } from "../examples/company.js";
import { defaultConfig, loadConfig, parseConfig } from "../src/config.js";
import { createRuntime } from "../src/runtime.js";

describe("command policy config", () => {
  it("uses safe defaults when the config file is missing", async () => {
    const config = await loadConfig(join(tmpdir(), "missing-objectfs.config.json"));
    expect(config).toEqual(defaultConfig);
  });

  it("rejects enabling network without an allow list", () => {
    expect(() =>
      parseConfig({
        commands: { python: false, javascript: false, network: true },
        network: { allowedUrlPrefixes: [], allowedMethods: ["GET", "HEAD"] },
      }),
    ).toThrow(/allowedUrlPrefixes is empty/);
  });

  it("keeps python, javascript, and curl unavailable by default", async () => {
    const runtime = await createRuntime({ tree: companyTree, cwd: "/" });
    expect((await runtime.exec("python3 -c 'print(1)'")).exitCode).not.toBe(0);
    expect((await runtime.exec("js-exec -c 'console.log(1)'")).exitCode).not.toBe(0);
    expect((await runtime.exec("curl https://example.com")).exitCode).not.toBe(0);
  });

  it("registers optional runtimes when config enables them", async () => {
    const runtime = await createRuntime({
      tree: companyTree,
      cwd: "/",
      config: {
        commands: { python: true, javascript: true, network: true },
        network: {
          allowedUrlPrefixes: ["https://example.com"],
          allowedMethods: ["GET", "HEAD"],
        },
      },
    });

    expect((await runtime.exec("type python3")).stdout).toContain("python3");
    expect((await runtime.exec("type js-exec")).stdout).toContain("js-exec");
    expect((await runtime.exec("type curl")).stdout).toContain("curl");
    expect((await runtime.exec("python3 -c 'print(1)'")).stdout.trim()).toBe("1");
    expect((await runtime.exec("js-exec -c 'console.log(1 + 2)'")).stdout.trim()).toBe(
      "3",
    );
  });

  it("loads policy from a config file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "objectfs-config-"));
    const path = join(dir, "objectfs.config.json");
    await writeFile(
      path,
      JSON.stringify({
        commands: { python: false, javascript: true, network: false },
      }),
    );

    const runtime = await createRuntime({
      tree: companyTree,
      cwd: "/",
      config: await loadConfig(path),
    });
    expect((await runtime.exec("type js-exec")).exitCode).toBe(0);
    expect((await runtime.exec("type python3")).exitCode).not.toBe(0);
  });
});
