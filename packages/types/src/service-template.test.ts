import { describe, expect, it } from 'vitest';
import { Builder } from 'builder-pattern';

import { serviceTemplateSchema, type ServiceTemplate } from './service-template.js';

describe('serviceTemplateSchema.safeParse()', () => {
  it('accepts a stored VAT rate outside the request enum', () => {
    const template = Builder<ServiceTemplate>()
      .id('template-1').companyId('company-1').name('Work').unit('h').vatRate('7').description(null).isActive(true)
      .createdAt('2026-01-01T00:00:00.000Z').updatedAt('2026-01-01T00:00:00.000Z')
      .build();

    expect(serviceTemplateSchema.safeParse(template)).toEqual({ success: true, data: template });
  });
});
