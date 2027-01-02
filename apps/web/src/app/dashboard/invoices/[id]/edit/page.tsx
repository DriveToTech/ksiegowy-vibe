import Link from 'next/link';
import { getInvoice, getContractors, getServiceTemplates, getContractorServiceRates } from '../../../../../lib/api';
import type { ContractorServiceRate } from '../../../../../lib/api';
import { Button } from '../../../../../components/atoms/Button';
import { ErrorState } from '../../../../../components/molecules/ErrorState';
import { PageHeader } from '../../../../../components/molecules/PageHeader';
import { requireAuthSession } from '../../../../../lib/auth';
import { t } from '../../../../../lib/translations';
import InvoiceDraftForm from '../../InvoiceDraftForm';
import { emptyLine } from '../../../../../lib/invoice-line-calculation';
import type { VatRate } from '../../../../../lib/api-types';
import { fallbackUnlessContractViolation, rethrowContractViolation } from '../../../../../lib/api-client';

export default async function EditInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireAuthSession(`/dashboard/invoices/${id}/edit`);

  const companyId = session.activeCompanyId;
  const activeEnvironment = session.activeKsefEnvironment;

  if (!companyId || !activeEnvironment) {
    return <ErrorState message={t.invoiceDetail.errors.companyNotFound} />;
  }

  let invoice;
  try {
    invoice = await getInvoice(companyId, id, activeEnvironment);
  } catch (e) {
    rethrowContractViolation(e);
    return (
      <div className="space-y-4">
        <ErrorState message={e instanceof Error ? e.message : t.invoiceDetail.errors.invoiceLoadFailed} />
        <Button href={`/dashboard/invoices/${id}`} variant="secondary">{t.newInvoice.backToInvoiceButton}</Button>
      </div>
    );
  }

  if (invoice.status !== 'DRAFT') {
    return (
      <div className="space-y-4">
        <ErrorState message={t.newInvoice.editNotDraftError(invoice.status)} />
        <Button href={`/dashboard/invoices/${id}`} variant="secondary">{t.newInvoice.backToInvoiceButton}</Button>
      </div>
    );
  }

  const [contractors, serviceTemplates] = await Promise.all([
    getContractors(companyId, activeEnvironment),
    getServiceTemplates(companyId).catch(fallbackUnlessContractViolation([])),
  ]);

  const allRates = await Promise.all(
    contractors.map((contractor) =>
      getContractorServiceRates(companyId!, contractor.id).catch(fallbackUnlessContractViolation<ContractorServiceRate[]>([])),
    ),
  ).then((results) => results.flat());

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/dashboard/invoices/${invoice.id}`}
          className="hidden min-h-11 items-center text-[13px] text-muted transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:inline-flex"
        >
          {invoice.invoiceNumber ? t.newInvoice.backToInvoiceLink(invoice.invoiceNumber) : t.newInvoice.backToInvoiceButton}
        </Link>
        <PageHeader
          eyebrow={t.newInvoice.editPageEyebrow}
          title={t.newInvoice.editPageTitle}
          description={t.newInvoice.editPageDescription}
        />
      </div>
      <InvoiceDraftForm
        companyId={companyId}
        activeEnvironment={activeEnvironment}
        invoiceId={invoice.id}
        initialDraft={{
          contractorId: invoice.contractorId ?? contractors[0]?.id ?? '',
          issueDate: invoice.issueDate,
          saleDate: invoice.saleDate ?? '',
          paymentDueDate: invoice.paymentDueDate ?? '',
          paymentMethod: invoice.paymentMethod === 'CASH' ? 'CASH' : 'BANK_TRANSFER',
          lines:
            invoice.lines.length > 0
              ? invoice.lines.map((line) => ({
                  name: line.name,
                  quantity: line.quantity,
                  unit: line.unit ?? 'szt.',
                  unitNetPrice: line.unitNetPrice,
                  vatRate: line.vatRate as VatRate,
                }))
              : [emptyLine()],
          notes: invoice.notes ?? '',
        }}
        contractors={contractors}
        serviceTemplates={serviceTemplates}
        contractorRates={allRates}
      />
    </div>
  );
}
