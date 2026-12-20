import { describe, expect, it } from "vitest";
import { companyTree } from "../examples/company.js";
import { MemoryObjectProvider } from "../src/memory-provider.js";

describe("memory mapping", () => {
  const provider = new MemoryObjectProvider(companyTree);

  it("maps objects to directories and attributes to files", async () => {
    expect((await provider.stat("/company")).kind).toBe("directory");
    expect(await provider.list("/company")).toEqual([
      "actions",
      "departments",
      "employees",
      "metadata",
      "name",
      "projects",
      "status",
    ]);
    expect(new TextDecoder().decode(await provider.read("/company/name"))).toBe("Acme\n");
  });

  it("keeps JSON strings as leaf files", async () => {
    const stat = await provider.stat("/company/metadata");
    expect(stat.kind).toBe("file");
    expect(stat.leaf).toBe(true);
    expect(stat.traversable).toBe(false);
    expect(stat.logicalType).toBe("string");
    expect(stat.mediaType).toBe("application/json");
    expect(new TextDecoder().decode(await provider.read("/company/metadata"))).toBe(
      '{"founded":1998,"age":30}\n',
    );
    await expect(provider.list("/company/metadata")).rejects.toThrow(/ENOTDIR/);
  });

  it("resolves object references as symlinks to the same identity", async () => {
    const link = await provider.lstat("/company/departments/engineering/employees/alice");
    expect(link.kind).toBe("symlink");
    expect(link.target).toBe("/company/employees/alice");

    const followed = await provider.stat("/company/departments/engineering/employees/alice");
    expect(followed.kind).toBe("directory");
    expect(followed.path).toBe("/company/employees/alice");
    expect(new TextDecoder().decode(await provider.read("/company/employees/alice/name"))).toBe(
      "Alice\n",
    );
  });
});
