import { action, collection, json, ref } from "../src/schema.js";
import type { SchemaValue } from "../src/schema.js";

export const companyTree: Record<string, SchemaValue> = {
  company: {
    name: "Acme",
    status: "active",
    metadata: json({ founded: 1998, age: 30 }),
    departments: collection(
      {
        engineering: {
          name: "Engineering",
          description: "Builds the product",
          employees: {
            alice: ref("/company/employees/alice"),
          },
        },
        marketing: {
          name: "Marketing",
          description: "Tells the story",
        },
        finance: {
          name: "Finance",
          description: "Keeps the books",
        },
      },
      { create: false, delete: false, rename: false },
    ),
    employees: collection({
      alice: {
        name: "Alice",
        title: "Engineer",
      },
      bob: {
        name: "Bob",
        title: "Designer",
      },
    }),
    projects: collection({
      atlas: {
        name: "Atlas",
        status: "active",
      },
    }),
    actions: {
      export: action(() => "exported company\n"),
    },
  },
};
