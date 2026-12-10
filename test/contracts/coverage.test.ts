import { expect, test } from "bun:test";
import { assertPublicOperationCoverage } from "@contracts/coverage";

const POLICY = [{ method: "get", path: "/public/example" }] as const;

test("public coverage ignores metadata, health, auth and private ERP routes", () => {
  expect(() =>
    assertPublicOperationCoverage(
      {
        paths: {
          "/public/example": { summary: "Example", parameters: [], get: {} },
          "/health/live": { get: { security: [] } },
          "/auth/sign-in": { post: { security: [] } },
          "/o/company/vehicles": { get: {} },
        },
      },
      POLICY,
    ),
  ).not.toThrow();
});

test("new public paths cannot silently disappear during contract import", () => {
  expect(() =>
    assertPublicOperationCoverage(
      { paths: { "/public/example": { get: {} }, "/public/new": { get: {} } } },
      POLICY,
    ),
  ).toThrow("Unreviewed public operation: GET /public/new");
});

test.each(["post", "put", "patch", "delete", "head", "options", "trace"])(
  "detects new %s operations even on a supported path",
  (method) => {
    expect(() =>
      assertPublicOperationCoverage(
        { paths: { "/public/example": { get: {}, [method]: {} } } },
        POLICY,
      ),
    ).toThrow(`Unreviewed public operation: ${method.toUpperCase()} /public/example`);
  },
);

test("detects removed operations", () => {
  expect(() => assertPublicOperationCoverage({ paths: {} }, POLICY)).toThrow(
    "Missing source operation: GET /public/example",
  );
});
