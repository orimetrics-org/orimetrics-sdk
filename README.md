# Orimetrics SDK

**English** · [Español](README.es.md)

Framework-independent TypeScript SDK for building public vehicle websites and integrating with
Orimetrics public APIs. Use it with React, Vue, Svelte, or plain JavaScript. Types are included.

- Browse vehicle listings, filters, photos, organization profiles, and dealership branding.
- Send vehicle inquiries and appraisal requests to Orimetrics ERP.
- Upload the photos declared in an appraisal request.

The SDK exposes public website operations. It does not provide private ERP access, inventory syncing,
appraisal valuations, or UI components. Optional React helpers are not available yet.

## Installation

**Pre-release:** this checkout is version `0.0.0` and publishing is disabled with `private: true`.
Making the repository public does not publish the npm package.

Until the first registry release, build an archive using Bun **1.4.5**:

```sh
git clone https://github.com/orimetrics-org/orimetrics-sdk.git
cd orimetrics-sdk
bun install --frozen-lockfile
bun run build
bun pm pack --ignore-scripts
```

Then install the generated archive from your website project using either package manager:

```sh
bun add /path/to/orimetrics-sdk/orimetrics-sdk-0.0.0.tgz
# Or:
npm install /path/to/orimetrics-sdk/orimetrics-sdk-0.0.0.tgz
```

After a release is published to npm, registry installation will be:

```sh
bun add @orimetrics/sdk
# Or:
npm install @orimetrics/sdk
```

The package is ESM and targets ES2022 with browser Web APIs such as `fetch`, `AbortController`, and
`Blob`. Use a compatible browser and an ESM-capable build tool. Bun is needed to develop this
repository, not to run the SDK in a browser. Import supported APIs from `@orimetrics/sdk`.

## Create a client

```ts
import { createOrimetricsClient } from "@orimetrics/sdk";

const client = createOrimetricsClient({
  baseUrl: "https://api.orimetrics.com",
  organizationSlug: "your-organization",
  timeoutMs: 15_000,
});

const page = await client.vehicles.list({ limit: 12 });
```

Use `http://localhost:3000` for local development. Supply the API origin, not a `/public/o/...` route.
Replace example slugs with those configured in Orimetrics; a client belongs to one organization.
Creating it does not make a request. The examples below reuse this `client` inside an async context.

`timeoutMs` defaults to 15 seconds and can be overridden per request. You can also supply
`fetch: (request, init) => fetch(request, init)` for a custom transport; forward both arguments.
The same adapter handles API requests and signed storage uploads.

Public requests omit session cookies. No permanent API key or ERP login belongs in browser code.
The SDK has no automatic retries, persistent cache, or browser storage.

## Organization and dealerships

```ts
const profile = await client.organization.getProfile({ limit: 25, offset: 0 });
const dealership = await client.dealerships.getProfile("dealership-slug");

const companyLogo = client.organization.logoUrl();
const dealershipLogo = client.dealerships.logoUrl("dealership-slug");
```

Profiles include public contacts, website configuration, branding, and a paginated `dealerships.items`
collection. Contact and branding fields can be `null`. Check `branding.logo` before displaying a logo;
URL helpers build absolute URLs without fetching or confirming that an image exists.

## Browse vehicles

```ts
const filters = {
  brand: ["toyota", "mazda"],
  priceMin: "10000.00",
  priceMax: "25000.00",
  limit: 12,
};
const inventory = await client.vehicles.list({ ...filters, sort: "price_asc" });

if (inventory.hasMore) {
  const nextPage = await client.vehicles.list({
    ...filters,
    sort: "price_asc",
    offset: inventory.offset + inventory.limit,
  });
}

const listing = await client.vehicles.get("vehicle-listing-slug");
const cover = listing.photos.find((photo) => photo.isCover) ?? listing.photos[0];

if (cover) {
  const imageUrl = client.vehicles.photoUrl(listing.slug, cover.slug, "card");
}
```

Use `listings`, `total`, `hasMore`, `facets`, and `ranges` from the response to build the inventory UI.
Facet values come from the server. Filters support search, dealership, city, brand, model, condition,
fuel type, transmission, vehicle type, availability, price, year, and mileage. Categorical filters
accept arrays; `availability` accepts `available` and `reserved`. A detail response can also be `sold`.
Image variants are `thumbnail`, `card`, and `gallery`.

Prices remain decimal strings and dates remain strings. Filtering, visibility, and sorting are
server responsibilities. The SDK does not infer availability or cache listings.

To keep filters in the website URL:

```ts
import {
  parseVehicleFilters,
  serializeVehicleFilters,
  updateVehicleFilters,
} from "@orimetrics/sdk";

const currentFilters = parseVehicleFilters(window.location.search);
const changedFilters = updateVehicleFilters(currentFilters, { brand: ["toyota"] });
const query = serializeVehicleFilters(changedFilters);
const updatedUrl = new URL(window.location.href);
updatedUrl.search = query;
window.history.replaceState(null, "", updatedUrl);

const filteredPage = await client.vehicles.list(changedFilters);
```

Changing filters resets `offset` to `0`. Use an empty array or `undefined` in the changes to clear a
filter. Serialization returns a query without `?`. Parse only inventory query parameters; unknown
keys, invalid values, and repeated scalar parameters throw `TypeError`.

## Send a vehicle inquiry

First call `client.inquiries.getForm(listingSlug)`. If `enabled` is false, hide or disable submission.
For an enabled form, display `privacyNotice.url`, apply `limits`, and configure your Turnstile widget
with `turnstile.siteKey` and `turnstile.action`. The website renders the widget and obtains its token.

This example prepares **one new inquiry** after the visitor has seen the notice. `visitorAcknowledged`
is your checkbox state, and `tokenFromWidget` is the current token from that form's Turnstile widget.
Retain the form configuration that you displayed; do not silently replace its privacy version.

```ts
import type { InquirySubmission } from "@orimetrics/sdk";

import { validateInquirySubmission } from "@orimetrics/sdk";

const listingSlug = "vehicle-listing-slug";
const inquiryForm = await client.inquiries.getForm(listingSlug);

// Display the notice and widget before continuing with the visitor's response.
if (!inquiryForm.enabled || !visitorAcknowledged) {
  throw new Error("The inquiry form must be enabled and the privacy notice acknowledged.");
}

const inquiry: InquirySubmission = {
  customer: {
    displayName: "María Pérez",
    contacts: [{ kind: "phone", value: "099 123 4567", countryCode: "EC" }],
    preferredContactChannel: "whatsapp",
  },
  message: "I would like to arrange a visit.",
  privacyVersion: inquiryForm.privacyNotice.version,
  privacyAcknowledged: true,
  turnstileToken: tokenFromWidget,
};

validateInquirySubmission(inquiry, inquiryForm);
const inquiryKey = crypto.randomUUID();
// Keep inquiry, inquiryKey, and listingSlug in application state before sending.
const inquiryReceipt = await client.inquiries.submit(listingSlug, inquiry, {
  idempotencyKey: inquiryKey,
});
```

The receipt is `{ accepted: true }`. It acknowledges intake, not a vehicle reservation or a message
sent to the visitor. Supply at least one contact, with at most one phone and one email. Local phone
numbers require a country code. The server validates and normalizes contact details.

Generate the key **once per logical submission**, outside retry callbacks. A timeout, cancellation
following dispatch, or network failure can leave the result unknown. For an explicit retry, retain
the original organization, listing, key, and business payload; only the Turnstile token may be refreshed.
Do not re-create the key or overwrite the original consent to recover an acknowledgment. Validation
against a current form is for new submissions; it must not block recovery of a previously attempted one.
Disable duplicate clicks in the UI.

## Submit a vehicle for appraisal

An appraisal sends vehicle and contact information to a selected dealership. It does not calculate a
valuation or create an offer. Load `appraisals.getForm(dealershipSlug)` and display its privacy notice,
limits, and Turnstile widget before preparing the request. Use consent and a token from this appraisal
form, separately from any inquiry form.

```ts
import type { AppraisalSubmission } from "@orimetrics/sdk";

import { validateAppraisalSubmission } from "@orimetrics/sdk";

const dealershipSlug = "dealership-slug";
const appraisalForm = await client.appraisals.getForm(dealershipSlug);

// Continue only after the visitor has reviewed this notice and completed the widget.
if (
  !appraisalForm.enabled ||
  !appraisalForm.privacyNotice.url ||
  !appraisalForm.privacyNotice.version ||
  !visitorAcknowledged
) {
  throw new Error("The appraisal form must be configured and the privacy notice acknowledged.");
}

let appraisal: AppraisalSubmission = {
  customer: {
    displayName: "María Pérez",
    contacts: [{ kind: "email", value: "maria@example.com" }],
  },
  vehicle: {
    submittedBrand: "Toyota",
    submittedModel: "Corolla",
    modelYear: 2020,
    submittedCity: "Quito",
    conditionDescription: "Good condition; inspection pending.",
    odometerValue: 50000,
    odometerUnit: "km",
    expectedPriceUsd: "15000.00",
  },
  privacyVersion: appraisalForm.privacyNotice.version,
  privacyAcknowledged: true,
  turnstileToken: tokenFromWidget,
};
```

`expectedPriceUsd` is the seller's asking price. Unknown optional values can be omitted or `null`.
An odometer reading needs both `odometerValue` and `odometerUnit` (`km` or `mi`).

### Optional photos, before submitting

If the visitor selects photos, declare them in the **original request**. Check `appraisalForm.photos`
for availability, supported types, size, and count limits. This example uses one JPEG `selectedFile`
from your file input; skip it for a submission without photos.

```ts
import type { AppraisalPhotoInput } from "@orimetrics/sdk";

if (selectedFile.type !== "image/jpeg") {
  throw new TypeError("Select a JPEG for this example.");
}

const declaredPhoto: AppraisalPhotoInput = {
  filename: selectedFile.name,
  contentType: "image/jpeg",
  byteSize: selectedFile.size,
  altText: "Front view",
};
appraisal = { ...appraisal, photos: [declaredPhoto] };
```

Send the prepared appraisal, with or without photo metadata:

```ts
validateAppraisalSubmission(appraisal, appraisalForm);
const appraisalKey = crypto.randomUUID();
// Retain this key, payload, and dealership before sending; reuse them for an uncertain retry.
const appraisalReceipt = await client.appraisals.submit(dealershipSlug, appraisal, {
  idempotencyKey: appraisalKey,
});
```

The receipt contains `accepted: true`, `reference`, and `photos`. It does not grant access to private
appraisal status. If you included the JPEG above, upload it using its corresponding receipt entry:

```ts
const reservedPhoto = appraisalReceipt.photos[0];

if (reservedPhoto?.state === "upload_available") {
  await client.appraisals.uploadPhoto(reservedPhoto, selectedFile, declaredPhoto);
  await client.appraisals.completePhoto(dealershipSlug, appraisalReceipt.reference, reservedPhoto);
}
```

Keep files, their original metadata, and receipt entries paired in submission order; use photo slugs
when reconciling later receipts. Uploads send raw `File`/`Blob` bodies, not `FormData`.

Photo states are `upload_available`, `temporarily_unavailable`, `upload_closed`, and
`completion_accepted`. An accepted appraisal remains accepted if a photo upload fails. Recover photo
steps independently; do not create another appraisal. Replaying the original submission can recover
upload instructions but never extends their expiry. Completion acknowledges queueing, not completed
image processing. Do not log signed URLs, completion tokens, or Turnstile tokens.

## Errors, deadlines, and cancellation

```ts
import { OrimetricsError } from "@orimetrics/sdk";

const controller = new AbortController();

try {
  const results = await client.vehicles.list(
    { limit: 12 },
    { signal: controller.signal, timeoutMs: 5_000 },
  );
} catch (error) {
  if (error instanceof Error && error.name === "AbortError") {
    // This request was cancelled by its caller.
  } else if (error instanceof OrimetricsError) {
    // Map kind/status/code to a suitable UI message; keep requestId for support.
    console.error({
      kind: error.kind,
      status: error.status,
      code: error.code,
      requestId: error.requestId,
      retryAfterMs: error.retryAfterMs,
    });
  } else {
    throw error;
  }
}
```

Call `controller.abort()` when the view no longer needs the request. Also guard against an older
request overwriting the result of a newer one. Cancellation does not undo a submitted inquiry or appraisal.

- `http`: an unsuccessful HTTP response; `status`, `code`, `requestId`, and `retryAfterMs` are available
  when provided. Honor `retryAfterMs`, especially after HTTP 429.
- `network`: the request could not complete; browser CORS and redirect failures may appear here.
- `timeout`: the request exceeded its deadline.
- `protocol`: the response did not match the expected format.
- Invalid configuration or locally rejected input throws `TypeError`; caller cancellation uses `AbortError`.

## Website integration

Configure the API to allow your website origin through CORS, including `Content-Type`, `Idempotency-Key`,
and the photo completion `Authorization` header. Expose `X-Request-ID` and `Retry-After` for diagnostics.
Photo storage must allow the same origin, `PUT`, `Content-Type`, and `If-None-Match`. Turnstile, form
settings, and photo storage must be configured in the deployment.

The website owns routing, components, consent, loading/error states, duplicate-click prevention, and
retry controls. Render returned text safely and validate links before displaying them. Verify the
complete flow against your environment before delivering a client website.

## Development

Use Bun **1.4.5** and the committed lockfile:

```sh
bun install --frozen-lockfile
bun run dev          # Watch the library build
bun run fmt          # Format explicitly
bun run check:ci     # Audit, formatting, lint, types, contract integrity, build, and tests
```

Run the full check locally before pushing. GitHub Actions is disabled.
Husky checks formatting, lint, and types before commits and builds/tests before pushes. Package tests
verify an isolated consumer, declarations, and browser bundling. They use mocked services and do not
contact the live API. Linux/macOS `tar` is required for the package test.

Type checking uses TypeScript 7 (`@typescript/native` alias); contract generation uses the TypeScript 6
compatibility API (`typescript` alias). Both are development dependencies. Ordinary contract checks
use the committed snapshot and need no backend checkout. Keep both READMEs synchronized when APIs change.

## Documentation and support

The detailed guides below are currently in English:

- [Client configuration and transport](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/transport.md)
- [Vehicle browsing and filters](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/vehicle-browsing.md)
- [Inquiry validation and recovery](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/vehicle-inquiries.md)
- [Appraisals, photos, and recovery](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/appraisal-submissions.md)
- [Contract updates and endpoint coverage](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/contracts/README.md)
- [Source architecture](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/src/README.md)

For bugs, open a [GitHub issue](https://github.com/orimetrics-org/orimetrics-sdk/issues) with the SDK
version, a minimal reproduction, and a request ID if available. Remove personal data and tokens.
