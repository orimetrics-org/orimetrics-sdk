import type { PublicOperation } from "@contracts/policy";

import { PUBLIC_OPERATIONS } from "@contracts/policy";
import { objectValue } from "@contracts/values";

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"] as const;

/** Require explicit review when Engine adds or removes a public website operation. */
export const assertPublicOperationCoverage = (
  input: unknown,
  operations: readonly PublicOperation[] = PUBLIC_OPERATIONS,
): void => {
  const document = objectValue(input, "OpenAPI document");
  const paths = objectValue(document.paths, "OpenAPI paths");
  const expected = new Set(operations.map(({ method, path }) => `${method.toUpperCase()} ${path}`));
  const actual = new Set<string>();

  for (const [path, value] of Object.entries(paths)) {
    if (!path.startsWith("/public/")) {
      continue;
    }

    const item = objectValue(value, `path ${path}`);

    for (const method of METHODS) {
      if (Object.hasOwn(item, method)) {
        actual.add(`${method.toUpperCase()} ${path}`);
      }
    }
  }

  const unreviewed = [...actual].filter((operation) => !expected.has(operation)).sort();
  const missing = [...expected].filter((operation) => !actual.has(operation)).sort();

  if (unreviewed.length > 0 || missing.length > 0) {
    throw new Error(
      [
        "Public endpoint coverage differs from the SDK policy. Review the SDK implementation and operation policy before importing.",
        ...unreviewed.map((operation) => `Unreviewed public operation: ${operation}`),
        ...missing.map((operation) => `Missing source operation: ${operation}`),
      ].join("\n"),
    );
  }
};
