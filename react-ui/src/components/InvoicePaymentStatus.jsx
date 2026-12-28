import { getNextBillingMonth, getPaymentSummary } from '../utils/invoicePayment'
import './InvoicePaymentStatus.css'

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })

export default function InvoicePaymentStatus({ invoice, compact = false }) {
  const { state, paid, remaining } = getPaymentSummary(invoice)
  if (state === 'partial') {
    return (
      <div className="invoice-payment-status">
        <span className="status-badge status-badge--shortfall">Thiếu {currency.format(remaining)}</span>
        {!compact && <span>Đã thu {currency.format(paid)}</span>}
        {!compact && invoice.invoiceType !== 'final' && <span>Chuyển kỳ {getNextBillingMonth(invoice.billingMonth)}</span>}
      </div>
    )
  }
  if (state === 'paid') return <span className="status-badge status-badge--success">Đã thu đủ</span>
  if (invoice.status === 'overdue') return <span className="status-badge status-badge--danger">Quá hạn</span>
  return <span className="status-badge status-badge--warning">Chưa thu</span>
}
