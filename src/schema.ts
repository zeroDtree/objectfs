export type ActionHandler = (
  args: string[],
) =>
  | string
  | { stdout?: string; stderr?: string; exitCode?: number }
  | Promise<string | { stdout?: string; stderr?: string; exitCode?: number }>;

export interface JsonLeaf {
  $json: string;
  writable?: boolean;
}

export interface RefNode {
  $ref: string;
}

export interface ActionNode {
  $action: ActionHandler;
}

export interface CollectionNode {
  $collection: Record<string, SchemaValue>;
  create?: boolean;
  delete?: boolean;
  rename?: boolean;
}

export interface ObjectNode {
  [key: string]: SchemaValue;
}

export type SchemaValue =
  | string
  | number
  | boolean
  | null
  | JsonLeaf
  | RefNode
  | ActionNode
  | CollectionNode
  | ObjectNode
  | SchemaValue[];

export function json(value: string | object, writable = true): JsonLeaf {
  return {
    $json: typeof value === "string" ? value : JSON.stringify(value),
    writable,
  };
}

export function ref(path: string): RefNode {
  return { $ref: path };
}

export function action(handler: ActionHandler): ActionNode {
  return { $action: handler };
}

export function collection(
  items: Record<string, SchemaValue>,
  policy: { create?: boolean; delete?: boolean; rename?: boolean } = {},
): CollectionNode {
  return {
    $collection: items,
    create: policy.create ?? true,
    delete: policy.delete ?? true,
    rename: policy.rename ?? true,
  };
}

export function isJsonLeaf(value: SchemaValue): value is JsonLeaf {
  return isPlainObject(value) && "$json" in value && typeof value.$json === "string";
}

export function isRefNode(value: SchemaValue): value is RefNode {
  return isPlainObject(value) && "$ref" in value && typeof value.$ref === "string";
}

export function isActionNode(value: SchemaValue): value is ActionNode {
  return isPlainObject(value) && "$action" in value && typeof value.$action === "function";
}

export function isCollectionNode(value: SchemaValue): value is CollectionNode {
  return isPlainObject(value) && "$collection" in value && isPlainObject(value.$collection);
}

export function isPlainObject(value: unknown): value is Record<string, SchemaValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
