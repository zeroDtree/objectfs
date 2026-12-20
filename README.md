# ObjectFS

Operate objects as a filesystem.

[![Node.js](https://img.shields.io/badge/node-%3E%3D20.19-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

Browse with `cd` and `ls`, read with `cat`, and change objects with ordinary shell commands. [just-bash](https://github.com/vercel-labs/just-bash) runs the shell. ObjectFS maps the object tree, enforces structural rules, and publishes those rules under `/.caps`.

## Features

- Navigate and edit objects with a Unix shell
- Map objects, collections, references, and actions onto paths
- Express structural rules as capabilities, not `chmod`
- Inspect a live, read-only `/.caps` view
- Keep JSON strings as leaves; query them with `jq`

## Quick start

```bash
npm install
npm start
```

Run one command without opening the shell:

```bash
npm start -- -c 'ls -l /company'
```

## Example

```bash
cd /company
ls
cat name
grep -R Engineering departments
edit status --old active --new inactive
jq .age metadata
caps departments
jq .capabilities.createChild /.caps/company/departments/.stat
```

## Concepts

### Mapping

Providers declare node types. ObjectFS never infers structure from file contents.

| Object | Path |
| --- | --- |
| Scalar value | File |
| JSON string | File, still a leaf |
| Object | Directory |
| Collection | Directory of members |
| Reference | Symbolic link |
| Action | Executable node, invoked with `run` |

A JSON leaf stays a file. `cat /company/metadata` prints the text; `cd /company/metadata` fails.

### Constraints

`chmod` cannot say “do not add or remove children, but do allow edits.” ObjectFS records that as capabilities:

| Scope | Capabilities |
| --- | --- |
| Node | `read` `write` `execute` |
| Children | `list` `createChild` `deleteChild` `renameChild` |

The provider enforces these rules. `ls` and `stat` stay native.

In the sample tree, departments are fixed:

```bash
mkdir departments/research                 # denied
rm -r departments/finance                  # denied
echo Platform > departments/engineering/name
```

```text
EACCES: cannot create child 'research' under /company/departments: createChild=false
```

### Caps view

```bash
caps /company/departments
cat /.caps/company/departments/.stat
```

`/.caps` is a live, read-only projection. Delete an object and its cap path disappears with it.

## Usage

### In-memory tree

```ts
import { createRuntime, json, ref } from "./src/index.js";

const runtime = await createRuntime({
  tree: {
    user: {
      name: "Alice",
      metadata: json({ age: 30 }),
      manager: ref("/users/bob"),
    },
  },
});

await runtime.exec("cat /user/name");
```

Plain objects become directories with a fixed shape. Use `collection()` when members may be added or removed.

### Custom provider

Implement `ObjectProvider` when the data lives in another system:

```ts
import { createRuntime, type ObjectProvider } from "./src/index.js";

const runtime = await createRuntime({ provider, cwd: "/" });
await runtime.exec("ls /");
```

## Commands

| Command | Purpose |
| --- | --- |
| `cd` `ls` `pwd` `cat` `grep` `sed` `awk` `jq` | Native just-bash tools |
| `mkdir` `rm` `mv` `stat` | Native just-bash tools |
| `caps PATH` | Capability summary |
| `edit PATH --old OLD --new NEW [...]` | Replace each `OLD` once |
| `run PATH` | Execute an action |

## Configuration

[`objectfs.config.json`](objectfs.config.json) controls optional just-bash runtimes. The default policy keeps the safe built-in command set:

```json
{
  "commands": {
    "python": false,
    "javascript": false,
    "network": false
  },
  "network": {
    "allowedUrlPrefixes": [],
    "allowedMethods": ["GET", "HEAD"]
  }
}
```

Set `python`, `javascript`, or `network` to `true` to enable those runtimes. Network access also requires at least one `allowedUrlPrefixes` entry. The CLI loads this file from the current directory; `createRuntime()` can take the same object as `config`.

## Development

```bash
npm test
npm run typecheck
npm run build
```

In-process only. No FUSE mount, no disk sync.

## License

[MIT](https://opensource.org/licenses/MIT)
