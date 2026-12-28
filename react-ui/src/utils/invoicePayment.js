// A cash collection closes the invoice even if the balance moves to the next bill.
export function getPaymentSummary(invoice, amount) {
  const total = Math.max(0, Number(invoice?.totalAmount) || 0)
  const closed = invoice?.status?.toLowerCase() === 'paid'
  const recorded = closed ? invoice.paidAmount ?? total : 0
  const paid = Math.min(Math.max(0, Number(amount ?? recorded) || 0), total)
  const remaining = total - paid
  const state = paid > 0 && remaining > 0 ? 'partial'
    : remaining === 0 && (closed || total > 0) ? 'paid' : 'unpaid'
  return { total, paid, remaining, state }
}

export function getNextBillingMonth(billingMonth) {
  const match = String(billingMonth || '').match(/^(\d{4})-(\d{2})/)
  if (!match) return 'kỳ sau'
  const month = Number(match[2])
  return month === 12 ? `01/${Number(match[1]) + 1}` : `${String(month + 1).padStart(2, '0')}/${match[1]}`
}

export function summarizeInvoices(invoices) {
  const items = invoices.map(invoice => ({ ...invoice, payment: getPaymentSummary(invoice) }))
  const pending = items.filter(item => item.payment.state !== 'paid')
  return {
    tongSoHoaDon: items.length,
    hoaDonDaThanhToan: items.length - pending.length,
    tongTienDaThu: items.reduce((sum, item) => sum + item.payment.paid, 0),
    tongTienChuaThu: pending.reduce((sum, item) => sum + item.payment.remaining, 0),
    danhSachChuaThu: pending,
  }
}
