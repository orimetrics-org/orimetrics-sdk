# Orimetrics SDK

[English](README.md) · **Español**

SDK de TypeScript independiente del framework para crear sitios web públicos de vehículos e integrar
las API públicas de Orimetrics. Puedes usarlo con React, Vue, Svelte o JavaScript. Incluye tipos.

- Consulta vehículos, filtros, fotos, perfiles de organizaciones e identidad visual de concesionarios.
- Envía consultas sobre vehículos y solicitudes de avalúo al ERP de Orimetrics.
- Sube las fotos declaradas en una solicitud de avalúo.

El SDK expone las operaciones para sitios web públicos. No ofrece acceso privado al ERP, sincronización
de inventario, cálculo de avalúos ni componentes de interfaz. Las utilidades opcionales para React aún
no están disponibles.

## Instalación

**Versión preliminar:** este código está en la versión `0.0.0` y la publicación está deshabilitada con
`private: true`. Hacer público el repositorio no publica el paquete en npm.

Hasta la primera publicación en el registro, genera un archivo del paquete con Bun **1.4.5**:

```sh
git clone https://github.com/orimetrics-org/orimetrics-sdk.git
cd orimetrics-sdk
bun install --frozen-lockfile
bun run build
bun pm pack --ignore-scripts
```

Luego instala el archivo generado desde el proyecto de tu sitio web con uno de estos gestores:

```sh
bun add /ruta/a/orimetrics-sdk/orimetrics-sdk-0.0.0.tgz
# O bien:
npm install /ruta/a/orimetrics-sdk/orimetrics-sdk-0.0.0.tgz
```

Cuando se publique una versión en npm, podrás instalarla desde el registro:

```sh
bun add @orimetrics/sdk
# O bien:
npm install @orimetrics/sdk
```

El paquete usa ESM y está dirigido a ES2022 con API web del navegador como `fetch`, `AbortController`
y `Blob`. Usa un navegador compatible y una herramienta de compilación que admita ESM. Bun es necesario
para desarrollar este repositorio, no para ejecutar el SDK en el navegador. Importa las API admitidas
desde `@orimetrics/sdk`.

## Crear un cliente

```ts
import { createOrimetricsClient } from "@orimetrics/sdk";

const client = createOrimetricsClient({
  baseUrl: "https://api.orimetrics.com",
  organizationSlug: "your-organization",
  timeoutMs: 15_000,
});

const page = await client.vehicles.list({ limit: 12 });
```

Usa `http://localhost:3000` para desarrollo local. Proporciona el origen de la API, no una ruta
`/public/o/...`. Sustituye los slugs de ejemplo por los configurados en Orimetrics; cada cliente
pertenece a una organización. Crearlo no realiza solicitudes. Los siguientes ejemplos reutilizan
este `client` dentro de un contexto asíncrono.

`timeoutMs` tiene un valor predeterminado de 15 segundos y puede ajustarse por solicitud. También puedes
proporcionar `fetch: (request, init) => fetch(request, init)` para personalizar el transporte; reenvía
ambos argumentos. El mismo adaptador gestiona solicitudes a la API y cargas a URLs firmadas de almacenamiento.

Las solicitudes públicas omiten las cookies de sesión. No incluyas claves permanentes de API ni
credenciales del ERP en el navegador. El SDK no tiene reintentos automáticos, caché persistente ni
almacenamiento en el navegador.

## Organización y concesionarios

```ts
const profile = await client.organization.getProfile({ limit: 25, offset: 0 });
const dealership = await client.dealerships.getProfile("dealership-slug");

const companyLogo = client.organization.logoUrl();
const dealershipLogo = client.dealerships.logoUrl("dealership-slug");
```

Los perfiles incluyen contactos públicos, configuración del sitio web, identidad visual y una colección
paginada en `dealerships.items`. Los campos de contacto e identidad visual pueden ser `null`.
Comprueba `branding.logo` antes de mostrar un logotipo; las utilidades de URL construyen direcciones
absolutas sin descargar ni confirmar que exista la imagen.

## Consultar vehículos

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

Usa `listings`, `total`, `hasMore`, `facets` y `ranges` de la respuesta para crear la interfaz del
inventario. Los valores de las facetas provienen del servidor. Los filtros permiten buscar por texto,
concesionario, ciudad, marca, modelo, condición, combustible, transmisión, tipo de vehículo,
disponibilidad, precio, año y kilometraje. Los filtros de categorías aceptan arreglos; `availability`
admite `available` y `reserved`. El detalle también puede indicar `sold`.
Las variantes de imagen son `thumbnail`, `card` y `gallery`.

Los precios se mantienen como cadenas decimales y las fechas como cadenas de texto. El servidor controla
los filtros, la visibilidad y el orden. El SDK no deduce disponibilidad ni almacena vehículos en caché.

Para conservar los filtros en la URL del sitio:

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

Cambiar filtros restablece `offset` a `0`. Usa un arreglo vacío o `undefined` en los cambios para eliminar
un filtro. La serialización devuelve la consulta sin `?`. Analiza únicamente parámetros del inventario;
las claves desconocidas, los valores inválidos y los parámetros escalares repetidos generan `TypeError`.

## Enviar una consulta sobre un vehículo

Primero llama a `client.inquiries.getForm(listingSlug)`. Si `enabled` es falso, oculta o deshabilita el
envío. Si está habilitado, muestra `privacyNotice.url`, aplica `limits` y configura el widget de
Turnstile con `turnstile.siteKey` y `turnstile.action`. El sitio muestra el widget y obtiene su token.

Este ejemplo prepara **una consulta nueva** después de que el visitante haya visto el aviso.
`visitorAcknowledged` es el estado de la casilla de aceptación y `tokenFromWidget` es el token vigente
del widget de Turnstile de ese formulario. Conserva la configuración que mostraste; no sustituyas su
versión del aviso de privacidad sin informar al visitante.

```ts
import type { InquirySubmission } from "@orimetrics/sdk";

import { validateInquirySubmission } from "@orimetrics/sdk";

const listingSlug = "vehicle-listing-slug";
const inquiryForm = await client.inquiries.getForm(listingSlug);

// Muestra el aviso y el widget antes de continuar con la respuesta del visitante.
if (!inquiryForm.enabled || !visitorAcknowledged) {
  throw new Error("El formulario debe estar habilitado y el aviso de privacidad aceptado.");
}

const inquiry: InquirySubmission = {
  customer: {
    displayName: "María Pérez",
    contacts: [{ kind: "phone", value: "099 123 4567", countryCode: "EC" }],
    preferredContactChannel: "whatsapp",
  },
  message: "Me gustaría coordinar una visita.",
  privacyVersion: inquiryForm.privacyNotice.version,
  privacyAcknowledged: true,
  turnstileToken: tokenFromWidget,
};

validateInquirySubmission(inquiry, inquiryForm);
const inquiryKey = crypto.randomUUID();
// Conserva inquiry, inquiryKey y listingSlug en el estado de la aplicación antes de enviar.
const inquiryReceipt = await client.inquiries.submit(listingSlug, inquiry, {
  idempotencyKey: inquiryKey,
});
```

La respuesta es `{ accepted: true }`. Confirma la recepción, no una reserva del vehículo ni un mensaje
enviado al visitante. Incluye al menos un contacto, con un máximo de un teléfono y un correo electrónico.
Los números locales necesitan un código de país. El servidor valida y normaliza los contactos.

Genera la clave **una vez por solicitud lógica**, fuera de las funciones de reintento. Un tiempo de espera
agotado, una cancelación posterior al envío o un error de red pueden dejar el resultado sin confirmar.
Para reintentar explícitamente, conserva la organización, el vehículo, la clave y los datos originales;
solo puedes renovar el token de Turnstile. No generes otra clave ni sobrescribas el consentimiento original
para recuperar una confirmación. La validación contra el formulario vigente corresponde a solicitudes
nuevas; no debe bloquear la recuperación de una solicitud ya intentada. Evita clics duplicados en la interfaz.

## Enviar un vehículo para avalúo

Una solicitud de avalúo envía los datos del vehículo y del contacto a un concesionario seleccionado.
No calcula un valor ni crea una oferta. Consulta `appraisals.getForm(dealershipSlug)` y muestra el aviso
de privacidad, los límites y el widget de Turnstile antes de preparar la solicitud. Usa el consentimiento
y el token de este formulario de avalúo, de forma independiente al formulario de consulta sobre un vehículo.

```ts
import type { AppraisalSubmission } from "@orimetrics/sdk";

import { validateAppraisalSubmission } from "@orimetrics/sdk";

const dealershipSlug = "dealership-slug";
const appraisalForm = await client.appraisals.getForm(dealershipSlug);

// Continúa solo cuando el visitante haya revisado este aviso y completado el widget.
if (
  !appraisalForm.enabled ||
  !appraisalForm.privacyNotice.url ||
  !appraisalForm.privacyNotice.version ||
  !visitorAcknowledged
) {
  throw new Error("El formulario debe estar configurado y el aviso de privacidad aceptado.");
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
    conditionDescription: "Buen estado; inspección pendiente.",
    odometerValue: 50000,
    odometerUnit: "km",
    expectedPriceUsd: "15000.00",
  },
  privacyVersion: appraisalForm.privacyNotice.version,
  privacyAcknowledged: true,
  turnstileToken: tokenFromWidget,
};
```

`expectedPriceUsd` es el precio solicitado por el vendedor. Puedes omitir los valores opcionales
desconocidos o usar `null`. Una lectura de odómetro necesita tanto `odometerValue` como `odometerUnit`
(`km` o `mi`).

### Fotos opcionales, antes de enviar

Si el visitante selecciona fotos, decláralas en la **solicitud original**. Revisa `appraisalForm.photos`
para conocer la disponibilidad, los tipos admitidos y los límites de tamaño y cantidad. Este ejemplo usa
un JPEG, `selectedFile`, obtenido de tu selector de archivos; omite este paso para enviar sin fotos.

```ts
import type { AppraisalPhotoInput } from "@orimetrics/sdk";

if (selectedFile.type !== "image/jpeg") {
  throw new TypeError("Selecciona un JPEG para este ejemplo.");
}

const declaredPhoto: AppraisalPhotoInput = {
  filename: selectedFile.name,
  contentType: "image/jpeg",
  byteSize: selectedFile.size,
  altText: "Vista frontal",
};
appraisal = { ...appraisal, photos: [declaredPhoto] };
```

Envía la solicitud preparada, con o sin metadatos de fotos:

```ts
validateAppraisalSubmission(appraisal, appraisalForm);
const appraisalKey = crypto.randomUUID();
// Conserva esta clave, los datos y el concesionario; reutilízalos si el resultado queda incierto.
const appraisalReceipt = await client.appraisals.submit(dealershipSlug, appraisal, {
  idempotencyKey: appraisalKey,
});
```

La respuesta contiene `accepted: true`, `reference` y `photos`. No concede acceso al estado privado del
avalúo. Si incluiste el JPEG anterior, súbelo usando la entrada correspondiente de la respuesta:

```ts
const reservedPhoto = appraisalReceipt.photos[0];

if (reservedPhoto?.state === "upload_available") {
  await client.appraisals.uploadPhoto(reservedPhoto, selectedFile, declaredPhoto);
  await client.appraisals.completePhoto(dealershipSlug, appraisalReceipt.reference, reservedPhoto);
}
```

Mantén cada archivo asociado a sus metadatos originales y a su entrada de respuesta, en el orden de envío;
usa los slugs de las fotos al conciliar respuestas posteriores. Las cargas envían directamente el cuerpo
`File`/`Blob`, sin `FormData`.

Los estados de las fotos son `upload_available`, `temporarily_unavailable`, `upload_closed` y
`completion_accepted`. Un avalúo aceptado sigue aceptado aunque falle una foto. Recupera cada paso de la
carga por separado; no crees otro avalúo. Repetir la solicitud original puede recuperar instrucciones de
carga, pero nunca amplía su vencimiento. Completar la carga confirma su incorporación a la cola, no que
la imagen haya terminado de procesarse. No registres URLs firmadas ni tokens de finalización o de Turnstile.

## Errores, tiempos de espera y cancelación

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
    // Quien inició la solicitud la canceló.
  } else if (error instanceof OrimetricsError) {
    // Usa kind/status/code para el mensaje de interfaz; conserva requestId para soporte.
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

Llama a `controller.abort()` cuando la vista ya no necesite la solicitud. Evita también que una respuesta
anterior sobrescriba el resultado de una solicitud más reciente. Cancelar no deshace una consulta o un
avalúo que ya se haya enviado.

- `http`: respuesta HTTP no exitosa; `status`, `code`, `requestId` y `retryAfterMs` están disponibles
  cuando se proporcionan. Respeta `retryAfterMs`, especialmente después de HTTP 429.
- `network`: la solicitud no pudo completarse; puede incluir errores de CORS o redirección del navegador.
- `timeout`: la solicitud superó su tiempo de espera.
- `protocol`: la respuesta no coincidió con el formato esperado.
- La configuración o los datos rechazados localmente generan `TypeError`; una cancelación usa `AbortError`.

## Integración del sitio web

Configura la API para permitir el origen de tu sitio mediante CORS, incluidos `Content-Type`,
`Idempotency-Key` y el encabezado `Authorization` para completar fotos. Expón `X-Request-ID` y `Retry-After`
para diagnóstico. El almacenamiento de fotos debe permitir el mismo origen, `PUT`, `Content-Type` e
`If-None-Match`. Turnstile, los formularios y el almacenamiento deben estar configurados en el entorno.

El sitio controla las rutas, los componentes, el consentimiento, los estados de carga y error, la prevención
de clics duplicados y los reintentos. Muestra el texto recibido de forma segura y valida los enlaces antes
de mostrarlos. Verifica el flujo completo en tu entorno antes de entregar el sitio a un cliente.

## Desarrollo

Usa Bun **1.4.5** y el archivo de bloqueo de dependencias del repositorio:

```sh
bun install --frozen-lockfile
bun run dev          # Reconstruye la biblioteca al detectar cambios
bun run fmt          # Aplica el formato explícitamente
bun run check:ci     # Auditoría, formato, lint, tipos, contrato, compilación y pruebas
```

Husky comprueba formato, lint y tipos antes de los commits, y compila y ejecuta pruebas antes de los
pushes. Las pruebas del paquete verifican un consumidor aislado, las declaraciones y el empaquetado para
navegador. Usan servicios simulados y no contactan la API real. La prueba del paquete requiere `tar` de
Linux/macOS.

La comprobación de tipos usa TypeScript 7 (alias `@typescript/native`); la generación del contrato usa
la API de compatibilidad de TypeScript 6 (alias `typescript`). Ambos son dependencias de desarrollo.
Las comprobaciones habituales usan el contrato incluido y no necesitan una copia del backend.
Mantén ambos READMEs sincronizados cuando cambien las API.

## Documentación y soporte

Las siguientes guías detalladas están disponibles en inglés:

- [Configuración del cliente y transporte](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/transport.md)
- [Consulta de vehículos y filtros](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/vehicle-browsing.md)
- [Validación y recuperación de consultas](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/vehicle-inquiries.md)
- [Avalúos, fotos y recuperación](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/docs/appraisal-submissions.md)
- [Actualización del contrato y cobertura de endpoints](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/contracts/README.md)
- [Arquitectura del código](https://github.com/orimetrics-org/orimetrics-sdk/blob/main/src/README.md)

Para reportar errores, abre un [issue en GitHub](https://github.com/orimetrics-org/orimetrics-sdk/issues)
con la versión del SDK, un ejemplo mínimo que reproduzca el problema y el identificador de solicitud si
está disponible. Elimina los datos personales y los tokens.
