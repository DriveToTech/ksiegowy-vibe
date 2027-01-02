/**
 * Business-rule failures of company management. The global error handler passes a 4xx
 * `statusCode` and the message through, so services never import Fastify.
 */
export class CompanyDomainError extends Error {
  public constructor(
    public readonly statusCode: 400 | 401 | 403 | 404 | 409 | 410,
    message: string,
  ) {
    super(message);
    this.name = 'CompanyDomainError';
  }
}
