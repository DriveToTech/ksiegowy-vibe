/** Polish e-mail copy of an issued invoice. */
export const buildInvoiceEmailContent = (invoiceNumber: string, companyName: string) => ({
  subject: `Faktura ${invoiceNumber} — ${companyName}`,
  html: `<p>W załączniku przesyłamy fakturę <strong>${invoiceNumber}</strong>.</p>`,
  attachmentFileName: `faktura-${invoiceNumber.replace(/[/\\]/g, '-')}.pdf`,
});
