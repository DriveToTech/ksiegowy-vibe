/* global URL, fetch, console */
// Refreshes contract/ksef-openapi.snapshot.json from the official KSeF OpenAPI document.
// Usage: pnpm --filter @ksiegowy/ksef-client contract:refresh
// The snapshot keeps verbatim path items and every transitively referenced component schema;
// nothing is edited by hand. Review the diff before committing.
import { writeFile } from 'node:fs/promises';

const sourceUrl = 'https://api.ksef.mf.gov.pl/docs/v2/openapi.json';
const snapshotPath = new URL('./ksef-openapi.snapshot.json', import.meta.url);

const includedPaths = [
  '/security/public-key-certificates',
  '/auth/challenge',
  '/auth/ksef-token',
  '/auth/{referenceNumber}',
  '/auth/rev2/{referenceNumber}',
  '/auth/token/redeem',
  '/auth/token/refresh',
  '/sessions/online',
  '/sessions/online/{referenceNumber}/invoices',
  '/sessions/online/{referenceNumber}/close',
  '/sessions/{referenceNumber}',
  '/sessions/{referenceNumber}/invoices',
  '/sessions/{referenceNumber}/invoices/{invoiceReferenceNumber}',
  '/sessions/{referenceNumber}/invoices/ksef/{ksefNumber}/upo',
  '/sessions/{referenceNumber}/invoices/{invoiceReferenceNumber}/upo',
  '/sessions/{referenceNumber}/upo/{upoReferenceNumber}',
  '/invoices/query/metadata',
  '/invoices/ksef/{ksefNumber}'
];

const response = await fetch(sourceUrl);
if (!response.ok) throw new Error(`Fetching ${sourceUrl} failed with status ${response.status}`);
const source = await response.json();

const paths = {};
for (const path of includedPaths) {
  if (source.paths[path] === undefined) throw new Error(`Path ${path} is missing from the source specification`);
  paths[path] = source.paths[path];
}

const schemas = {};
const pendingSchemaNames = [];
const collectReferences = (node) => {
  if (Array.isArray(node)) return node.forEach(collectReferences);
  if (node === null || typeof node !== 'object') return;
  for (const [key, value] of Object.entries(node)) {
    if (key === '$ref' && typeof value === 'string') {
      const schemaName = value.replace('#/components/schemas/', '');
      if (!value.startsWith('#/components/schemas/')) throw new Error(`Unsupported reference ${value}`);
      if (schemas[schemaName] === undefined) {
        schemas[schemaName] = source.components.schemas[schemaName];
        pendingSchemaNames.push(schemaName);
      }
    } else {
      collectReferences(value);
    }
  }
};

collectReferences(paths);
while (pendingSchemaNames.length > 0) collectReferences(schemas[pendingSchemaNames.pop()]);

const buildMatch = source.info.description.match(/\(build ([^)]+)\)/);
const snapshot = {
  'x-snapshot': {
    sourceUrl,
    fetchedAt: new Date().toISOString().slice(0, 10),
    sourceVersion: source.info.description.match(/Wersja API:\*\*\s*([0-9.]+)/)?.[1] ?? null,
    sourceBuild: buildMatch?.[1] ?? null,
    note: 'Trimmed to the paths used by @ksiegowy/ksef-client plus transitively referenced schemas. Do not edit by hand.'
  },
  openapi: source.openapi,
  info: source.info,
  servers: source.servers,
  paths,
  components: {
    schemas: Object.fromEntries(Object.entries(schemas).sort(([left], [right]) => left.localeCompare(right))),
    securitySchemes: source.components.securitySchemes
  }
};

await writeFile(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`Wrote ${Object.keys(paths).length} paths and ${Object.keys(schemas).length} schemas to ${snapshotPath.pathname}`);
