import { describe, expect, it } from "vitest";
import { companyTree } from "../examples/company.js";
import { createRuntime } from "../src/runtime.js";

describe("shell runtime", () => {
  async function setup() {
    return createRuntime({ tree: companyTree, cwd: "/" });
  }

  it("navigates and reads objects with native commands", async () => {
    const runtime = await setup();
    expect((await runtime.exec("cd /company && pwd")).stdout).toBe("/company\n");
    expect((await runtime.exec("cat name")).stdout).toBe("Acme\n");
    const listing = await runtime.exec("ls -l");
    expect(listing.exitCode).toBe(0);
    expect(listing.stdout).toContain("departments");
    expect(listing.stdout).not.toContain("[C- D- R-]");
  });

  it("searches, edits, and queries JSON leaves", async () => {
    const runtime = await setup();
    await runtime.exec("cd /company");
    expect((await runtime.exec("grep -R Engineering departments")).stdout).toContain(
      "Engineering",
    );
    expect((await runtime.exec("sed -i 's/active/inactive/' status")).exitCode).toBe(0);
    expect((await runtime.exec("cat status")).stdout).toBe("inactive\n");
    expect((await runtime.exec("jq .age metadata")).stdout.trim()).toBe("30");
    expect((await runtime.exec("cd metadata")).exitCode).not.toBe(0);
  });

  it("enforces structural policy from the shell", async () => {
    const runtime = await setup();
    await runtime.exec("cd /company");
    const mkdir = await runtime.exec("mkdir departments/research");
    expect(mkdir.exitCode).not.toBe(0);
    expect(mkdir.stderr).toMatch(/createChild=false/);

    const remove = await runtime.exec("rm -r departments/finance");
    expect(remove.exitCode).not.toBe(0);
    expect(remove.stderr).toMatch(/deleteChild=false/);

    expect(
      (await runtime.exec('echo Platform > departments/engineering/name')).exitCode,
    ).toBe(0);
    expect((await runtime.exec("cat departments/engineering/name")).stdout).toBe(
      "Platform\n",
    );
  });

  it("exposes metadata through native stat, caps, and /.caps", async () => {
    const runtime = await setup();
    const stat = await runtime.exec("stat /company/metadata");
    expect(stat.exitCode).toBe(0);
    expect(stat.stdout).not.toContain("Kind: file");
    expect(stat.stdout).not.toContain("Media Type: application/json");

    const caps = await runtime.exec("caps /company/departments");
    expect(caps.stdout).toContain("Create Children: NO");
    expect(caps.stdout).toContain("Delete Children: NO");

    expect(
      (await runtime.exec("jq .capabilities.createChild /.caps/company/departments/.stat"))
        .stdout.trim(),
    ).toBe("false");
    expect(
      (await runtime.exec("jq -r .mediaType /.caps/company/metadata")).stdout.trim(),
    ).toBe("application/json");
  });

  it("keeps /.caps read-only and live", async () => {
    const runtime = await setup();
    await expect(runtime.exec("echo x > /.caps/company/name")).rejects.toThrow(
      /EROFS/,
    );
    const mkdir = await runtime.exec("mkdir /.caps/foo");
    expect(mkdir.exitCode).not.toBe(0);
    expect(mkdir.stderr).toMatch(/EROFS/);

    expect((await runtime.exec("mkdir /company/projects/nova")).exitCode).toBe(0);
    expect(
      (await runtime.exec("jq -r .kind /.caps/company/projects/nova/.stat")).stdout.trim(),
    ).toBe("directory");

    expect((await runtime.exec("rm -r /company/projects/nova")).exitCode).toBe(0);
    expect((await runtime.exec("cat /.caps/company/projects/nova/.stat")).exitCode).not.toBe(
      0,
    );
  });

  it("does not mix /.caps into object-tree searches", async () => {
    const runtime = await setup();
    const grep = await runtime.exec("grep -R Engineering /company");
    expect(grep.stdout).toContain("Engineering");
    expect(grep.stdout).not.toContain("/.caps");
  });

  it("replaces unique strings through edit and runs object actions", async () => {
    const runtime = await setup();
    expect(
      (await runtime.exec("edit /company/name --old Acme --new North")).exitCode,
    ).toBe(0);
    expect((await runtime.exec("cat /company/name")).stdout).toBe("North\n");

    expect(
      (
        await runtime.exec(
          `edit /company/metadata --old '"age":30' --new '"age":31' --old '"founded":1998' --new '"founded":1999'`,
        )
      ).exitCode,
    ).toBe(0);
    expect((await runtime.exec("jq .age /company/metadata")).stdout.trim()).toBe("31");
    expect((await runtime.exec("jq .founded /company/metadata")).stdout.trim()).toBe(
      "1999",
    );

    expect((await runtime.exec("run /company/actions/export")).stdout).toBe(
      "exported company\n",
    );
  });

  it("rejects incomplete, missing, or non-unique edit replacements", async () => {
    const runtime = await setup();

    const missingNew = await runtime.exec("edit /company/name --old Acme");
    expect(missingNew.exitCode).not.toBe(0);
    expect((await runtime.exec("cat /company/name")).stdout).toBe("Acme\n");

    const missingOld = await runtime.exec(
      "edit /company/name --old Nowhere --new North",
    );
    expect(missingOld.exitCode).not.toBe(0);
    expect((await runtime.exec("cat /company/name")).stdout).toBe("Acme\n");

    expect((await runtime.exec("echo 'aa aa' > /company/projects/atlas/name")).exitCode).toBe(
      0,
    );
    const duplicate = await runtime.exec(
      "edit /company/projects/atlas/name --old aa --new bb",
    );
    expect(duplicate.exitCode).not.toBe(0);
    expect((await runtime.exec("cat /company/projects/atlas/name")).stdout).toBe(
      "aa aa\n",
    );

    const readonly = await runtime.exec(
      "edit /.caps/company/metadata --old application/json --new text/plain",
    );
    expect(readonly.exitCode).not.toBe(0);
  });

  it("hints at caps when chmod is rejected", async () => {
    const runtime = await setup();
    const file = await runtime.exec("chmod 444 /company/name");
    expect(file.exitCode).not.toBe(0);
    expect(file.stderr).toContain("caps /company/name");
    expect(file.stderr).toContain("cat /.caps/company/name");

    const directory = await runtime.exec("chmod 555 /company/departments");
    expect(directory.exitCode).not.toBe(0);
    expect(directory.stderr).toContain("cat /.caps/company/departments/.stat");
  });
});
