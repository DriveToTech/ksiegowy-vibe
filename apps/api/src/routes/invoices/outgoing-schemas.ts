const invoiceLineResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    position: { type: 'integer' },
    name: { type: 'string' },
    unit: { type: ['string', 'null'] },
    quantity: { type: 'string' },
    unitNetPrice: { type: 'string' },
    vatRate: { type: 'string' },
    netValue: { type: 'string' },
    vatValue: { type: 'string' },
    grossValue: { type: 'string' }
  },
  required: ['id', 'position', 'name', 'unit', 'quantity', 'unitNetPrice', 'vatRate', 'netValue', 'vatValue', 'grossValue']
} as const;

const vatBreakdownSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    vatRate: { type: 'string' },
    netAmount: { type: 'string' },
    vatAmount: { type: 'string' }
  },
  required: ['id', 'vatRate', 'netAmount', 'vatAmount']
} as const;

export const invoiceResponseSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    companyId: { type: 'string' },
    environment: { type: 'string', enum: ['TEST', 'PRODUCTION'] },
    contractorId: { type: ['string', 'null'] },
    invoiceNumber: { type: ['string', 'null'] },
    status: { type: 'string' },
    invoiceType: { type: 'string' },
    issueDate: { type: 'string' },
    saleDate: { type: ['string', 'null'] },
    placeOfIssue: { type: 'string' },
    sellerName: { type: ['string', 'null'] },
    sellerNip: { type: ['string', 'null'] },
    buyerName: { type: ['string', 'null'] },
    buyerNip: { type: ['string', 'null'] },
    totalNet: { type: 'string' },
    totalVat: { type: 'string' },
    totalGross: { type: 'string' },
    paymentReceived: { type: 'string' },
    paymentMethod: { type: 'string' },
    paymentDueDate: { type: ['string', 'null'] },
    currency: { type: 'string' },
    notes: { type: ['string', 'null'] },
    correctedInvoiceNumber: { type: ['string', 'null'] },
    correctionMode: { type: ['string', 'null'] },
    correctionReason: { type: ['string', 'null'] },
    correctionImpactType: { type: ['string', 'null'] },
    correctedInvoice: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        id: { type: 'string' },
        invoiceNumber: { type: ['string', 'null'] },
        issueDate: { type: 'string' },
        ksefReference: { type: ['string', 'null'] }
      },
      required: ['id', 'invoiceNumber', 'issueDate', 'ksefReference']
    },
    ksefStatus: { type: 'string' },
    ksefReference: { type: ['string', 'null'] },
    issuedAt: { type: ['string', 'null'] },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
    lines: { type: 'array', items: invoiceLineResponseSchema },
    vatBreakdown: { type: 'array', items: vatBreakdownSchema }
  },
  required: [
    'id', 'companyId', 'contractorId', 'invoiceNumber', 'status', 'invoiceType',
    'environment',
    'issueDate', 'saleDate', 'placeOfIssue', 'sellerName', 'sellerNip',
    'buyerName', 'buyerNip', 'totalNet', 'totalVat', 'totalGross', 'paymentReceived',
    'paymentMethod', 'paymentDueDate', 'currency', 'notes', 'correctedInvoiceNumber', 'correctionMode',
    'correctionReason', 'correctionImpactType', 'correctedInvoice',
    'ksefStatus', 'ksefReference', 'issuedAt', 'createdAt', 'updatedAt',
    'lines', 'vatBreakdown'
  ]
} as const;

export const invoiceListItemSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    companyId: { type: 'string' },
    environment: { type: 'string', enum: ['TEST', 'PRODUCTION'] },
    contractorId: { type: ['string', 'null'] },
    invoiceNumber: { type: ['string', 'null'] },
    status: { type: 'string' },
    invoiceType: { type: 'string' },
    issueDate: { type: 'string' },
    totalNet: { type: 'string' },
    totalVat: { type: 'string' },
    totalGross: { type: 'string' },
    currency: { type: 'string' },
    ksefStatus: { type: 'string' },
    issuedAt: { type: ['string', 'null'] },
    createdAt: { type: 'string' },
    updatedAt: { type: 'string' },
    contractor: {
      type: ['object', 'null'],
      additionalProperties: false,
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        nip: { type: ['string', 'null'] }
      },
      required: ['id', 'name', 'nip']
    }
  },
  required: [
    'id', 'companyId', 'contractorId', 'invoiceNumber', 'status', 'invoiceType',
    'environment',
    'issueDate', 'totalNet', 'totalVat', 'totalGross', 'currency',
    'ksefStatus', 'issuedAt', 'createdAt', 'updatedAt', 'contractor'
  ]
} as const;

export const companyIdParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 }
  },
  required: ['companyId']
} as const;

export const invoiceParamsSchema = {
  type: 'object',
  properties: {
    companyId: { type: 'string', minLength: 1 },
    id: { type: 'string', minLength: 1 }
  },
  required: ['companyId', 'id']
} as const;

export interface CompanyIdParams {
  companyId: string;
}

export interface InvoiceParams {
  companyId: string;
  id: string;
}
