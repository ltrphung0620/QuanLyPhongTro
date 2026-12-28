import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Clock, Loader2, RefreshCw, Search, Trash2, X } from 'lucide-react'
import { layDanhSachThanhToan, layHoaDonChuaThu, soKhopThanhToan, xoaThanhToan } from '../api'
import { useNotification } from '../context/NotificationContext'
import { formatMonth } from '../utils/month'
import { sortByRoomCode } from '../utils/roomSort'

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })

export default function BankTransactions() {
  const { toast, confirm } = useNotification()
  const [bankTransactions, setBankTransactions] = useState([])
  const [unpaidInvoices, setUnpaidInvoices] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [revision, setRevision] = useState(0)
  const reload = () => setRevision(value => value + 1)
  const [reconcileModalOpen, setReconcileModalOpen] = useState(false)
  const [reconcileTarget, setReconcileTarget] = useState(null) // bank transaction
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('')
  const [reconcileError, setReconcileError] = useState(null)
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    Promise.all([layDanhSachThanhToan(), layHoaDonChuaThu()])
      .then(([transactions, invoices]) => {
        if (!active) return
        setBankTransactions(transactions)
        setUnpaidInvoices(sortByRoomCode(invoices))
      })
      .catch(err => {
        if (active) setError(err.message || 'Không thể tải giao dịch ngân hàng.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    const refresh = ({ detail }) => {
      if (detail?.eventName?.startsWith('payment.') || detail?.eventName?.startsWith('invoice.')) reload()
    }
    window.addEventListener('realtime-event', refresh)
    return () => {
      active = false
      window.removeEventListener('realtime-event', refresh)
    }
  }, [revision])

  // Open Reconcile Modal
  const handleOpenReconcile = (bankTx) => {
    setReconcileTarget(bankTx)
    setSelectedInvoiceId('')
    setReconcileError(null)
    setReconcileModalOpen(true)
  }

  // Submit Reconcile
  const handleReconcileSubmit = async (e) => {
    e.preventDefault()
    setReconcileError(null)
    setReconcileSubmitting(true)

    const invoiceId = parseInt(selectedInvoiceId)
    if (isNaN(invoiceId)) {
      setReconcileError('Vui lòng chọn một hóa đơn để đối soát')
      setReconcileSubmitting(false)
      return
    }

    try {
      await soKhopThanhToan(reconcileTarget.paymentTransactionId, { invoiceId })
      setReconcileModalOpen(false)
      reload()
    } catch (err) {
      console.error(err)
      setReconcileError(err.message || 'Lỗi khi đối soát giao dịch')
    } finally {
      setReconcileSubmitting(false)
    }
  }

  // Delete Bank transfer log
  const handleDeleteBankTx = async (id) => {
    const isConfirmed = await confirm('Bạn có chắc muốn xóa vĩnh viễn log chuyển khoản ngân hàng này?', 'Xác nhận xóa log chuyển khoản')
    if (!isConfirmed) return
    try {
      await xoaThanhToan(id)
      reload()
      toast.success('Đã xóa giao dịch chuyển khoản thành công.')
    } catch (err) {
      console.error(err)
      toast.error(err.message || 'Không thể xóa giao dịch chuyển khoản')
    }
  }

  const filteredBank = bankTransactions.filter(tx => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) return true
    return (
      (tx.content && tx.content.toLowerCase().includes(query)) ||
      (tx.paymentCode && tx.paymentCode.toLowerCase().includes(query)) ||
      (tx.accountNumber && tx.accountNumber.includes(query))
    )
  })

  return (
    <>
      <div className="payments-toolbar">
        <h2>Giao dịch ngân hàng ({filteredBank.length})</h2>
        <div className="search-box">
          <Search size={18} className="search-icon" />
          <input type="search" aria-label="Tìm giao dịch ngân hàng" placeholder="Tìm nội dung, mã, tài khoản..."
            value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
        </div>
      </div>
      {error ? (
        <div className="error-alert" role="alert"><AlertCircle size={20} />{error}</div>
      ) : loading ? (
        <div className="loading-container"><Loader2 className="spinner" size={36} />Đang tải giao dịch...</div>
      ) : filteredBank.length === 0 ? (
        <div className="payments-empty-state">
          <RefreshCw size={64} className="empty-icon" />
          <h3>Chưa có giao dịch chuyển khoản</h3>
          <p>Hệ thống webhook ngân hàng chưa gửi bản ghi nào về.</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="responsive-table custom-table">
            <thead>
              <tr>
                <th>Ngân hàng / GD ID</th>
                <th>Nội dung chuyển khoản</th>
                <th>Mã thanh toán</th>
                <th>Số tiền chuyển</th>
                <th>Ngày chuyển</th>
                <th>Trạng thái đối soát</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filteredBank.map((tx) => (
                <tr key={tx.paymentTransactionId}>
                  <td data-label="Ngân hàng / GD ID">
                    <div className="bank-provider-cell">
                      <strong>{tx.provider || 'SePay'}</strong>
                      <span className="subtext">GD: {tx.providerTransactionId}</span>
                    </div>
                  </td>
                  <td data-label="Nội dung chuyển khoản">
                    <span className="bank-content-txt" title={tx.content}>{tx.content}</span>
                  </td>
                  <td data-label="Mã thanh toán">
                    <span className="payment-code-lbl">{tx.paymentCode || 'N/A'}</span>
                  </td>
                  <td data-label="Số tiền chuyển">
                    <strong className={tx.transferType === 'out' ? 'text-danger' : 'text-success'}>
                      {tx.transferAmount == null ? '—' : (tx.transferType === 'out' ? '−' : '+') + currency.format(Math.abs(tx.transferAmount))}
                    </strong>
                  </td>
                  <td data-label="Ngày chuyển">
                    <span className="date-cell">
                      {tx.transactionDate ? new Date(tx.transactionDate).toLocaleString('vi-VN') : ''}
                    </span>
                  </td>
                  <td data-label="Trạng thái đối soát">
                    {tx.processStatus === 'paid' ? (
                      <div className="reconcile-status-badge success">
                        <CheckCircle2 size={12} />
                        <span>Đã đối soát{tx.matchedInvoiceId && ' (HĐ #' + tx.matchedInvoiceId + ')'}</span>
                      </div>
                    ) : (
                      <div className="reconcile-status-badge pending">
                        <Clock size={12} />
                        <span>{tx.transferType === 'out' ? 'Chuyển đi' : ({
                          failed: 'Đối soát thất bại', matched: 'Đã khớp', ignored: 'Bỏ qua'
                        }[tx.processStatus] || 'Chờ đối soát')}</span>
                      </div>
                    )}
                  </td>
                  <td data-label="Thao tác" style={{ textAlign: 'right' }}>
                    <div className="invoice-actions-flex">
                      {tx.processStatus !== 'paid' && (
                        <button
                          className="btn btn-success btn-xs"
                          disabled={tx.transferType === 'out'}
                          onClick={() => handleOpenReconcile(tx)}
                          title="Đối soát thủ công"
                        >
                          Đối soát
                        </button>
                      )}
                      <button
                        className="btn-card-edit btn-danger-icon"
                        onClick={() => handleDeleteBankTx(tx.paymentTransactionId)}
                        title="Xóa log"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual Reconcile Modal */}
      {reconcileModalOpen && reconcileTarget && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <span className="modal-title">Đối Soát Chuyển Khoản Thủ Công</span>
              <button className="btn-close-modal" onClick={() => setReconcileModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleReconcileSubmit}>
              <div className="modal-body">
                {reconcileError && (
                  <div className="error-alert">
                    <AlertCircle size={18} />
                    <span>{reconcileError}</span>
                  </div>
                )}

                <div className="checkout-tenant-summary-box" style={{ gridTemplateColumns: '1fr', gap: '4px' }}>
                  <p>Số tiền nhận: <strong>{currency.format(reconcileTarget.transferAmount)}</strong></p>
                  <p>Nội dung chuyển khoản: <em>"{reconcileTarget.content}"</em></p>
                  <p>Mã tham chiếu: <strong>{reconcileTarget.referenceCode || 'N/A'}</strong></p>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="rec-inv">Chọn hóa đơn chưa thanh toán để gán khớp *</label>
                  <select
                    id="rec-inv"
                    className="form-control"
                    required
                    value={selectedInvoiceId}
                    onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  >
                    <option value="">-- Chọn hóa đơn công nợ --</option>
                    {unpaidInvoices.map(inv => (
                      <option key={inv.invoiceId} value={inv.invoiceId}>
                        Phòng {inv.roomCode} - Cần thu: {currency.format(inv.totalAmount)} (Kỳ {formatMonth(inv.billingMonth)})
                      </option>
                    ))}
                  </select>
                  <span className="form-help">Hóa đơn sau khi khớp đối soát sẽ được đánh dấu trạng thái Đã thanh toán tự động.</span>
                </div>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setReconcileModalOpen(false)}
                  disabled={reconcileSubmitting}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="btn btn-success"
                  disabled={reconcileSubmitting}
                >
                  {reconcileSubmitting ? 'Đang khớp...' : 'Xác nhận khớp hóa đơn'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
