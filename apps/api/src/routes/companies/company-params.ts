export interface CompanyParams {
  id: string;
}

export const companyParamsSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 }
  },
  required: ['id']
} as const;
