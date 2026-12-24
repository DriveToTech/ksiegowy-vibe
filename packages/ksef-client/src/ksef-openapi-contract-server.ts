import { readFileSync } from 'node:fs';

import { Ajv } from 'ajv';
import type { ValidateFunction } from 'ajv';
import addFormatsModule from 'ajv-formats';

import { KSEF_BASE_URLS } from './client.js';

interface OpenApiOperation {
  readonly deprecated?: boolean;
  readonly security?: readonly unknown[];
  readonly parameters?: readonly { readonly name: string; readonly in: string; readonly required?: boolean; readonly schema?: { readonly type?: string } }[];
  readonly requestBody?: { readonly content: Record<string, { readonly schema: unknown }> };
  readonly responses: Record<string, { readonly content?: Record<string, { readonly schema: unknown }> }>;
}

interface OpenApiDocument {
  readonly servers: readonly { readonly url: string }[];
  readonly paths: Record<string, Record<string, OpenApiOperation>>;
  readonly components: { readonly schemas: Record<string, unknown> };
}

export interface ContractResponse {
  readonly status: number;
  readonly contentType?: 'application/json' | 'application/problem+json' | 'application/xml';
  readonly body?: unknown;
}

export interface ContractExchange {
  readonly operation: string;
  readonly deprecated: boolean;
  readonly requestViolations: string[];
  readonly responseViolations: string[];
}

const snapshotUrl = new URL('../contract/ksef-openapi.snapshot.json', import.meta.url);

export const ksefOpenApiDocument = JSON.parse(readFileSync(snapshotUrl, 'utf8')) as OpenApiDocument;

// OpenAPI 3.0 only honours `nullable` next to `type`, but the KSeF document also puts it next to
// `allOf` to mean "the value may be null". Ajv follows the strict reading, so rewrite those nodes.
const allowNullWhereNullable = (node: unknown): unknown => {
  if (Array.isArray(node)) return node.map(allowNullWhereNullable);
  if (node === null || typeof node !== 'object') return node;
  const entries = Object.entries(node).map(([key, value]) => [key, allowNullWhereNullable(value)] as const);
  const rewritten = Object.fromEntries(entries);
  if (rewritten.nullable !== true || 'type' in rewritten) return rewritten;
  const withoutNullable = { ...rewritten };
  delete withoutNullable.nullable;
  return { anyOf: [{ type: 'null' }, withoutNullable] };
};

const ajv = new Ajv({ strict: false, allErrors: true });
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;
addFormats(ajv);
ajv.addSchema(allowNullWhereNullable(ksefOpenApiDocument) as object, 'ksef');

const escapePointerSegment = (segment: string): string => segment.replaceAll('~', '~0').replaceAll('/', '~1');

const compileSchema = (...segments: string[]): ValidateFunction => {
  const pointer = `ksef#/${segments.map(escapePointerSegment).join('/')}`;
  const validate = ajv.getSchema(pointer);
  if (validate === undefined) throw new Error(`Schema ${pointer} is missing from the OpenAPI snapshot`);
  return validate;
};

const describeErrors = (validate: ValidateFunction): string =>
  (validate.errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message ?? ''}`.trim()).join('; ');

const specificityOrder = (template: string): number => (template.match(/\{/g) ?? []).length;

// The client's configured base paths are stripped, so fixing the base-path deviation does not change request matching.
const clientBasePaths = Object.values(KSEF_BASE_URLS).map((baseUrl) => new URL(baseUrl).pathname);

const pathTemplateMatchers = Object.keys(ksefOpenApiDocument.paths)
  .sort((left, right) => specificityOrder(left) - specificityOrder(right))
  .map((template) => ({
    template,
    pathParameterNames: [...template.matchAll(/\{([^}]+)\}/g)].map((match) => match[1] ?? ''),
    pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, '([^/]+)')}$`)
  }));

/**
 * Fake KSeF server driven by the official OpenAPI document. It records, per request, whether the
 * client addressed a documented operation with a conforming body, and validates every response
 * it returns against the schema the specification declares for that status code.
 */
export class KsefOpenApiContractServer {
  public readonly exchanges: ContractExchange[] = [];
  public readonly fetchImplementation: typeof fetch;

  public constructor(
    respond: (operation: string, requestInit: RequestInit | undefined) => ContractResponse
  ) {
    this.fetchImplementation = async (input, requestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      const method = (requestInit?.method ?? 'GET').toLowerCase();
      const clientBasePath = clientBasePaths.find((basePath) => url.pathname.startsWith(`${basePath}/`)) ?? '';
      const specificationPath = url.pathname.slice(clientBasePath.length);
      const matched = pathTemplateMatchers.find((matcher) => matcher.pattern.test(specificationPath));
      const operation = matched === undefined ? undefined : ksefOpenApiDocument.paths[matched.template]?.[method];
      const label = `${method.toUpperCase()} ${matched?.template ?? specificationPath}`;
      const exchange: ContractExchange = {
        operation: label,
        deprecated: operation?.deprecated === true,
        requestViolations: [],
        responseViolations: []
      };
      this.exchanges.push(exchange);

      if (matched === undefined || operation === undefined) {
        exchange.requestViolations.push('operation is not documented in the OpenAPI specification');
        return new Response('undocumented operation', { status: 404 });
      }

      this.validateRequest(exchange, matched, method, operation, url, requestInit);
      const response = respond(label, requestInit);
      this.validateResponse(exchange, matched.template, method, operation, response);
      const serializedBody = response.body === undefined ? null : response.contentType === 'application/xml' ? String(response.body) : JSON.stringify(response.body);
      return new Response(serializedBody, {
        status: response.status,
        ...(response.contentType === undefined ? {} : { headers: { 'Content-Type': response.contentType } })
      });
    };
  }

  public requestViolationsOf(operation: string): string[] {
    return this.exchanges.filter((exchange) => exchange.operation === operation).flatMap((exchange) => exchange.requestViolations);
  }

  public get responseViolations(): string[] {
    return this.exchanges.flatMap((exchange) => exchange.responseViolations);
  }

  private validateRequest(
    exchange: ContractExchange,
    matched: { readonly template: string; readonly pathParameterNames: string[]; readonly pattern: RegExp },
    method: string,
    operation: OpenApiOperation,
    url: URL,
    requestInit: RequestInit | undefined
  ): void {
    const template = matched.template;
    const headers = new Headers(requestInit?.headers);
    const violations = exchange.requestViolations;

    if (operation.security !== undefined && !(headers.get('authorization') ?? '').startsWith('Bearer ')) {
      violations.push('operation requires a Bearer token but none was sent');
    }

    const acceptedContentTypes = Object.keys(operation.responses['200']?.content ?? {});
    const accept = headers.get('accept');
    if (accept !== null && !acceptedContentTypes.includes(accept)) {
      violations.push(`Accept ${accept} is not among the documented 200 content types (${acceptedContentTypes.join(', ')})`);
    }

    const pathSegments = matched.pattern.exec(url.pathname.slice((clientBasePaths.find((basePath) => url.pathname.startsWith(`${basePath}/`)) ?? '').length))?.slice(1) ?? [];
    const declaredQueryNames = (operation.parameters ?? []).filter((parameter) => parameter.in === 'query').map((parameter) => parameter.name);
    for (const queryName of url.searchParams.keys()) {
      if (!declaredQueryNames.includes(queryName)) violations.push(`query parameter ${queryName} is not declared`);
    }
    (operation.parameters ?? []).forEach((parameter, parameterIndex) => {
      const rawValue =
        parameter.in === 'query' ? url.searchParams.get(parameter.name)
        : parameter.in === 'header' ? headers.get(parameter.name)
        : decodeURIComponent(pathSegments[matched.pathParameterNames.indexOf(parameter.name)] ?? '');
      if (rawValue === null || rawValue === '') {
        if (parameter.required === true || parameter.in === 'path') violations.push(`${parameter.in} parameter ${parameter.name} is required but missing`);
        return;
      }
      const validate = compileSchema('paths', template, method, 'parameters', String(parameterIndex), 'schema');
      const value = parameter.schema?.type === 'integer' ? Number(rawValue) : rawValue;
      if (!validate(value)) violations.push(`${parameter.in} parameter ${parameter.name}: ${describeErrors(validate)}`);
    });

    const declaredBody = operation.requestBody?.content['application/json'];
    if (requestInit?.body === undefined || requestInit.body === null) {
      if (declaredBody !== undefined) violations.push('request body is required but missing');
      return;
    }
    if (declaredBody === undefined) {
      violations.push('request body sent but the operation declares none');
      return;
    }
    if (headers.get('content-type') !== 'application/json') violations.push('Content-Type must be application/json');
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(String(requestInit.body));
    } catch {
      violations.push('request body is not JSON');
      return;
    }
    const validate = compileSchema('paths', template, method, 'requestBody', 'content', 'application/json', 'schema');
    if (!validate(parsedBody)) violations.push(`request body: ${describeErrors(validate)}`);
  }

  private validateResponse(
    exchange: ContractExchange,
    template: string,
    method: string,
    operation: OpenApiOperation,
    response: ContractResponse
  ): void {
    const violations = exchange.responseViolations;
    if (operation.responses[String(response.status)] === undefined) {
      violations.push(`status ${response.status} is not documented`);
      return;
    }
    if (response.contentType === undefined) {
      if (response.body !== undefined) violations.push('response body has no content type');
      return;
    }
    const declaredContent = operation.responses[String(response.status)]?.content?.[response.contentType];
    if (declaredContent === undefined) {
      if (response.body !== undefined) violations.push(`${response.contentType} is not documented for status ${response.status}`);
      return;
    }
    const validate = compileSchema('paths', template, method, 'responses', String(response.status), 'content', response.contentType, 'schema');
    if (!validate(response.body)) violations.push(`response ${response.status}: ${describeErrors(validate)}`);
  }
}
