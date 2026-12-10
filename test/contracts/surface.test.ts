import { expect, test } from "bun:test";
import { PUBLIC_OPERATIONS } from "@contracts/policy";
import { createOrimetricsClient } from "@sdk";
import { createAppraisal, createPhoto } from "../fixtures/appraisals";
import { createInquiry, INQUIRY_KEY } from "../fixtures/inquiries";

test("every pinned public operation is reachable through the SDK's supported surface", async () => {
  const observed = new Set<string>();
  const record = (method: string, url: string): void => {
    observed.add(`${method} ${new URL(url).pathname}`);
  };
  const client = createOrimetricsClient({
    baseUrl: "https://api.example.test",
    organizationSlug: "demo",
    fetch: async (request) => {
      record(request.method, request.url);

      return Response.json({ code: "UNAVAILABLE" }, { status: 503 });
    },
  });
  const options = { idempotencyKey: INQUIRY_KEY };
  const operations = [
    () => client.organization.getProfile(),
    () => client.dealerships.getProfile("north"),
    () => client.vehicles.list(),
    () => client.vehicles.get("listing"),
    () => client.inquiries.getForm("listing"),
    () => client.inquiries.submit("listing", createInquiry(), options),
    () => client.appraisals.getForm("north"),
    () => client.appraisals.submit("north", createAppraisal(), options),
    () => client.appraisals.completePhoto("north", "apr-receipt", createPhoto()),
  ];

  for (const operation of operations) {
    await expect(operation()).rejects.toMatchObject({ kind: "http", status: 503 });
  }

  record("GET", client.organization.logoUrl());
  record("GET", client.dealerships.logoUrl("north"));
  record("GET", client.vehicles.photoUrl("listing", "front", "card"));

  const parameters: Record<string, string> = {
    "{organizationSlug}": "demo",
    "{dealershipSlug}": "north",
    "{listingSlug}": "listing",
    "{requestReference}": "apr-receipt",
    "{photoSlug}": "front",
  };
  const expected = PUBLIC_OPERATIONS.map(({ method, path }) => {
    let resolved: string = path;

    for (const [parameter, value] of Object.entries(parameters)) {
      resolved = resolved.replaceAll(parameter, value);
    }

    return `${method.toUpperCase()} ${resolved}`;
  });

  expect([...observed].sort()).toEqual(expected.sort());
});
