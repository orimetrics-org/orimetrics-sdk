import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const OWNERS = ["organization", "vehicles", "inquiries", "appraisals"] as const;
const repositoryRoot = process.cwd();

interface ImportFixture {
  readonly path: string;
  readonly imports: readonly string[];
}

const lintFixtures = async (
  fixtures: readonly ImportFixture[],
  restricted: boolean,
): Promise<void> => {
  const directory = await mkdtemp(join(tmpdir(), "orimetrics-import-boundaries-"));

  try {
    await copyFile(join(repositoryRoot, ".oxlintrc.json"), join(directory, ".oxlintrc.json"));

    for (const fixture of fixtures) {
      const path = join(directory, fixture.path);

      await mkdir(dirname(path), { recursive: true });
      await writeFile(
        path,
        fixture.imports.map((name) => `import ${JSON.stringify(name)};`).join("\n"),
      );
    }

    const result = Bun.spawnSync(
      [join(repositoryRoot, "node_modules/.bin/oxlint"), "--format", "unix", "src"],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const output = result.stdout.toString();

    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(restricted ? 1 : 0);

    if (restricted) {
      for (const fixture of fixtures) {
        for (let line = 1; line <= fixture.imports.length; line++) {
          expect(output).toContain(`${fixture.path}:${line}:`);
        }
      }

      expect(output).toContain("no-restricted-imports");
    } else {
      expect(output).toBe("");
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

test("allows owner internals and public feature entry points with the upgraded linter", async () => {
  const publicImports = OWNERS.map((owner) => `@features/${owner}/index.${owner}`);

  await lintFixtures(
    [
      ...OWNERS.map((owner) => ({
        path: `src/features/${owner}/probe.ts`,
        imports: [
          `@features/${owner}/private`,
          `@features/${owner}/nested/private`,
          "@shared/api/transport",
          ...publicImports,
        ],
      })),
      { path: "src/client/probe.ts", imports: publicImports },
      { path: "src/features/future/probe.ts", imports: publicImports },
      { path: "src/shared/probe.ts", imports: ["@shared/api/transport"] },
    ],
    false,
  );
});

test("rejects cross-feature internals, including paths nested beneath index-like directories", async () => {
  const privateImports = OWNERS.flatMap((owner) => [
    `@features/${owner}/private`,
    `@features/${owner}/nested/private`,
    `@features/${owner}/index.${owner}/private`,
  ]);

  await lintFixtures(
    [
      ...OWNERS.map((owner) => ({
        path: `src/features/${owner}/probe.ts`,
        imports: privateImports.filter((name) => !name.startsWith(`@features/${owner}/`)),
      })),
      { path: "src/client/probe.ts", imports: privateImports },
      { path: "src/features/future/probe.ts", imports: privateImports },
    ],
    true,
  );
});

test("preserves browser-only imports, source aliases and dependency direction in every override", async () => {
  const restrictedImports = [
    "../private",
    "./private",
    "node:fs",
    "bun",
    "bun:test",
    "react",
    "react-dom/client",
  ];

  await lintFixtures(
    [
      ...[...OWNERS, "future"].map((owner) => ({
        path: `src/features/${owner}/probe.ts`,
        imports: [...restrictedImports, "@client/create-client", "@sdk"],
      })),
      { path: "src/client/probe.ts", imports: restrictedImports },
      { path: "src/probe.ts", imports: restrictedImports },
      {
        path: "src/shared/probe.ts",
        imports: [
          ...restrictedImports,
          "@features/vehicles/index.vehicles",
          "@client/create-client",
          "@sdk",
        ],
      },
    ],
    true,
  );
});
