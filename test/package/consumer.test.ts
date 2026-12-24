import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as appraisal from "../fixtures/appraisals";

const repositoryRoot = process.cwd();

let consumerDirectory: string;
let installedPackage: string;

const runCommand = (command: string[], cwd: string): void => {
  const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" });

  if (result.exitCode !== 0) {
    throw new Error(`${command.join(" ")}\n${result.stdout}\n${result.stderr}`);
  }
};

beforeAll(async () => {
  consumerDirectory = await mkdtemp(join(tmpdir(), "orimetrics-sdk-consumer-"));
  installedPackage = join(consumerDirectory, "node_modules/@orimetrics/sdk");
  await mkdir(installedPackage, { recursive: true });
  runCommand(
    [process.execPath, "pm", "pack", "--ignore-scripts", "--destination", consumerDirectory],
    repositoryRoot,
  );

  const archives = (await readdir(consumerDirectory)).filter((name) => name.endsWith(".tgz"));
  const archive = archives[0];

  if (archives.length !== 1 || !archive) {
    throw new Error("Expected exactly one package archive.");
  }

  runCommand(
    [
      "tar",
      "-xzf",
      join(consumerDirectory, archive),
      "--strip-components=1",
      "-C",
      installedPackage,
    ],
    repositoryRoot,
  );
  await writeFile(
    join(consumerDirectory, "package.json"),
    JSON.stringify({
      type: "module",
      private: true,
      dependencies: { "@orimetrics/sdk": `file:./${archive}` },
    }),
  );
  runCommand([process.execPath, "install", "--offline", "--ignore-scripts"], consumerDirectory);
});

afterAll(async () => {
  if (consumerDirectory) {
    await rm(consumerDirectory, { recursive: true, force: true });
  }
});

test("ships only the declared distribution and package documentation", async () => {
  const files = await readdir(installedPackage);

  expect(files.filter((file) => file !== ".bun-tag").sort()).toEqual([
    "LICENSE",
    "README.es.md",
    "README.md",
    "dist",
    "package.json",
  ]);
  expect(await Bun.file(join(installedPackage, "dist/index.js")).exists()).toBe(true);
  expect(await Bun.file(join(installedPackage, "dist/index.d.ts")).exists()).toBe(true);
});

test("declarations resolve without repository aliases or Bun ambient types", async () => {
  await writeFile(
    join(consumerDirectory, "consumer.ts"),
    `import type { OrimetricsOptions, OrganizationProfile, VehiclePage, VehicleListing, InquiryForm, InquirySubmission, InquiryReceipt, AppraisalSubmission, AppraisalReceipt, AppraisalForm } from "@orimetrics/sdk";
import { createHostedClient, createOrimetricsClient, OrimetricsError, validateInquirySubmission } from "@orimetrics/sdk";
const options: OrimetricsOptions = {
  baseUrl: "https://api.example.test",
  organizationSlug: "example",
  fetch: globalThis.fetch,
};
// @ts-expect-error organizationSlug is required.
const incomplete: OrimetricsOptions = { baseUrl: "https://api.example.test" };
// @ts-expect-error a transport must be a fetch-compatible function.
const invalidFetch: OrimetricsOptions = { ...options, fetch: "invalid" };
const client = createOrimetricsClient(options);
const hosted: typeof client = createHostedClient("example-motors");
const page: Promise<VehiclePage> = client.vehicles.list({ brand: ["toyota"], priceMin: "1.00" }, { timeoutMs: 5000 });
const listing: Promise<VehicleListing> = client.vehicles.get("listing");
const image: string = client.vehicles.photoUrl("listing", "photo", "card");
const dealer: Promise<OrganizationProfile> = client.dealerships.getProfile("north");
// @ts-expect-error Money stays a decimal string.
client.vehicles.list({ priceMin: 10 });
void [page, listing, image, dealer];
const inquiryForm: Promise<InquiryForm> = client.inquiries.getForm("listing");
const submission: InquirySubmission = { customer: { displayName: "Visitor", contacts: [{ kind: "email", value: "visitor@example.com" }] }, privacyVersion: "v1", privacyAcknowledged: true, turnstileToken: "token" };
const receipt: Promise<InquiryReceipt> = client.inquiries.submit("listing", submission, { idempotencyKey: "97c18d53-60b4-4b16-aad1-84cc66bf4df1" });
// @ts-expect-error Caller must supply an operation key.
client.inquiries.submit("listing", submission);
// @ts-expect-error Consent must be explicitly true.
const unacknowledged: InquirySubmission = { ...submission, privacyAcknowledged: false };
void [inquiryForm, receipt, unacknowledged, validateInquirySubmission];
const appraisalForm: Promise<AppraisalForm> = client.appraisals.getForm("north");
const appraisalInput: AppraisalSubmission = { ...submission, vehicle: { submittedBrand: "Toyota", submittedModel: "Corolla", submittedCity: "Quito", modelYear: 2020, conditionDescription: "Good", expectedPriceUsd: "15000.00" } };
const appraisalReceipt: Promise<AppraisalReceipt> = client.appraisals.submit("north", appraisalInput, { idempotencyKey: "97c18d53-60b4-4b16-aad1-84cc66bf4df1" });
// @ts-expect-error explicit idempotency key is required.
client.appraisals.submit("north", appraisalInput);
void [appraisalForm, appraisalReceipt];
const profile: Promise<OrganizationProfile> = client.organization.getProfile({ timeoutMs: 5000 });
// @ts-expect-error There is no arbitrary-route API.
client.GET("/private");
const error = new OrimetricsError({ kind: "network" });
void [options, incomplete, invalidFetch, profile, error];
`,
  );
  await writeFile(
    join(consumerDirectory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        types: [],
        lib: ["ES2022", "DOM", "DOM.Iterable"],
      },
      files: ["consumer.ts"],
    }),
  );
  runCommand(
    [join(repositoryRoot, "node_modules/.bin/tsc"), "-p", "tsconfig.json"],
    consumerDirectory,
  );
});

test("ESM entry bundles for a browser without source aliases", async () => {
  const entry = join(consumerDirectory, "consumer.js");

  await writeFile(
    entry,
    `import { createHostedClient, createOrimetricsClient, OrimetricsError, parseVehicleFilters, serializeVehicleFilters, updateVehicleFilters, validateInquirySubmission } from "@orimetrics/sdk";
let calls = 0;
if (!createHostedClient("example-motors").dealerships.logoUrl("north").startsWith("https://eng.orimetrics.com/public/o/example-motors/")) throw new Error("Hosted client failed");
const client = createOrimetricsClient({ baseUrl: "https://example.test", organizationSlug: "demo", fetch: async (request, init) => {
  calls++;
  if (init.credentials !== "omit") throw new Error("Credentials leaked");
  return new Response("unavailable", { status: 503 });
} });
if (calls !== 0) throw new Error("Construction performed a request");
try { await client.organization.getProfile(); throw new Error("Expected failure"); }
catch (error) { if (!(error instanceof OrimetricsError) || error.kind !== "http" || error.status !== 503) throw error; }
if (calls !== 1) throw new Error("Unexpected retry");
const filters = updateVehicleFilters(parseVehicleFilters("brand=toyota&offset=25"), { city: ["quito"] });
if (filters.offset !== 0 || !serializeVehicleFilters(filters).includes("brand=toyota")) throw new Error("Filter exports failed");
if (!client.vehicles.photoUrl("listing", "cover", "card").endsWith("/vehicles/listing/photos/cover?variant=card")) throw new Error("Photo URL failed");
if (!client.dealerships.logoUrl("north").endsWith("/d/north/branding/logo")) throw new Error("Logo URL failed");
try { await client.vehicles.list(filters); throw new Error("Expected failure"); }
catch (error) { if (!(error instanceof OrimetricsError) || error.status !== 503) throw error; }
if (calls !== 2) throw new Error("Unexpected vehicle retry");
const form = { enabled: true, privacyNotice: { url: "https://example.test/privacy", version: "v1" }, turnstile: { siteKey: "site-key", action: "inquiry" }, limits: { nameMaxCharacters: 100, messageMaxCharacters: 2000, maxPhones: 1, maxEmails: 1 } };
const submission = { customer: { displayName: "Visitor", contacts: [{ kind: "email", value: "visitor@example.com" }] }, privacyVersion: "v1", privacyAcknowledged: true, turnstileToken: "token" };
let inquiryCalls = 0;
const inquiries = createOrimetricsClient({ baseUrl: "https://example.test", organizationSlug: "demo", fetch: async (request, init) => {
  inquiryCalls++;
  if (init.credentials !== "omit") throw new Error("Inquiry credentials leaked");
  if (request.method === "GET") return Response.json(form);
  if (request.headers.get("Idempotency-Key") !== "97c18d53-60b4-4b16-aad1-84cc66bf4df1") throw new Error("Key changed");
  if (JSON.stringify(await request.json()) !== JSON.stringify(submission)) throw new Error("Payload changed");
  return Response.json({ accepted: true }, { status: 202 });
} }).inquiries;
validateInquirySubmission(submission, await inquiries.getForm("listing"));
const receipt = await inquiries.submit("listing", submission, { idempotencyKey: "97c18d53-60b4-4b16-aad1-84cc66bf4df1" });
if (receipt.accepted !== true || inquiryCalls !== 2) throw new Error("Inquiry workflow failed");`,
  );

  const result = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });

  expect(result.success).toBe(true);
  expect(result.logs).toHaveLength(0);
  runCommand([process.execPath, entry], consumerDirectory);
});

test("packed appraisal API submits, uploads raw photos and completes separately", async () => {
  const entry = join(consumerDirectory, "appraisal.js");
  const photo = appraisal.createPhoto();

  await writeFile(
    entry,
    `import { createOrimetricsClient, validateAppraisalSubmission } from "@orimetrics/sdk";
const form = ${JSON.stringify(appraisal.createAppraisalForm())};
const photo = ${JSON.stringify(photo)};
const declared = ${JSON.stringify(appraisal.createPhotoInput())};
const submission = ${JSON.stringify(appraisal.createAppraisal())};
submission.photos = [declared];
let calls = 0;
const client = createOrimetricsClient({ baseUrl: "https://api.example", organizationSlug: "demo", fetch: async (request, init) => {
 calls++;
 if (init.credentials !== "omit") throw new Error("Credentials leaked");
 if (calls === 1) return Response.json(form);
 if (calls === 2) {
  if (request.headers.get("Idempotency-Key") !== "97c18d53-60b4-4b16-aad1-84cc66bf4df1") throw new Error("Key changed");
  return Response.json({ accepted: true, reference: "apr-receipt", photos: [photo] }, { status: 202 });
 }
 if (calls === 3) {
  if (request.method !== "PUT" || await request.text() !== "abc" || request.headers.has("authorization")) throw new Error("Upload failed");
  return new Response(null);
 }
 if (request.headers.get("Authorization") !== "Bearer " + photo.upload.completionToken) throw new Error("Completion token missing");
 return Response.json({ accepted: true }, { status: 202 });
} });
validateAppraisalSubmission(submission, await client.appraisals.getForm("north"));
const receipt = await client.appraisals.submit("north", submission, { idempotencyKey: "97c18d53-60b4-4b16-aad1-84cc66bf4df1" });
await client.appraisals.uploadPhoto(receipt.photos[0], new Blob(["abc"], { type: "image/jpeg" }), declared);
await client.appraisals.completePhoto("north", receipt.reference, receipt.photos[0]);
if (calls !== 4) throw new Error("Unexpected request count");`,
  );
  const result = await Bun.build({ entrypoints: [entry], target: "browser", format: "esm" });

  expect(result.success).toBe(true);
  runCommand([process.execPath, entry], consumerDirectory);
});
