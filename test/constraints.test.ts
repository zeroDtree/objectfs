import { describe, expect, it } from "vitest";
import { companyTree } from "../examples/company.js";
import { ObjectFsAdapter } from "../src/adapter.js";
import { MemoryObjectProvider } from "../src/memory-provider.js";

describe("structural constraints", () => {
  async function setup() {
    const fs = new ObjectFsAdapter(new MemoryObjectProvider(companyTree));
    await fs.refresh();
    return fs;
  }

  it("exposes collection capabilities separately from content writes", async () => {
    const fs = await setup();
    const departments = await fs.nodeStat("/company/departments");
    expect(departments.capabilities.createChild).toBe(false);
    expect(departments.capabilities.deleteChild).toBe(false);
    expect(departments.capabilities.renameChild).toBe(false);

    const name = await fs.nodeStat("/company/departments/engineering/name");
    expect(name.capabilities.write).toBe(true);
  });

  it("rejects creating or deleting fixed children", async () => {
    const fs = await setup();
    await expect(fs.mkdir("/company/departments/research")).rejects.toThrow(
      /createChild=false/,
    );
    await expect(fs.rm("/company/departments/finance", { recursive: true })).rejects.toThrow(
      /deleteChild=false/,
    );
  });

  it("allows updating existing children while structure stays fixed", async () => {
    const fs = await setup();
    await fs.writeFile("/company/departments/engineering/name", "Platform");
    expect(await fs.readFile("/company/departments/engineering/name")).toBe("Platform");
  });

  it("allows mkdir and rm on open collections", async () => {
    const fs = await setup();
    await fs.mkdir("/company/projects/nova");
    expect(await fs.readdir("/company/projects")).toContain("nova");
    await fs.rm("/company/projects/nova", { recursive: true });
    expect(await fs.readdir("/company/projects")).not.toContain("nova");
  });

  it("rejects chmod because object policy is not a Unix mode", async () => {
    const fs = await setup();
    await expect(fs.chmod("/company/name", 0o444)).rejects.toThrow(/EPERM/);
    await expect(fs.chmod("/company/name", 0o444)).rejects.toThrow(
      /caps \/company\/name/,
    );
    await expect(fs.chmod("/company/name", 0o444)).rejects.toThrow(
      /cat \/\.caps\/company\/name/,
    );
    await expect(fs.chmod("/company/departments", 0o555)).rejects.toThrow(
      /cat \/\.caps\/company\/departments\/\.stat/,
    );
  });
});
