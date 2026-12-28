import { useEffect, useState } from 'react'
import { AlertCircle, ArrowDownLeft, ArrowUpRight, Edit3, History, Loader2, Plus, Search, Trash2, X } from 'lucide-react'
import {
  doiTenChiPhiCoDinh,
  layDanhSachChiPhiCoDinh,
  layDanhSachGiaoDich,
  layDanhSachPhong,
  ngungTheoDoiChiPhiCoDinh,
  suaGiaoDichPhatSinh,
  themGiaoDichPhatSinh,
  xoaGiaoDichPhatSinh
} from '../api'
import { useNotification } from '../context/NotificationContext'
import { getCurrentMonthValue } from '../utils/month'
import { sortByRoomCode } from '../utils/roomSort'
import { DateInput, MonthInput } from '../components/CalendarInput'
import BankTransactions from './BankTransactions'
import './Payments.css'

const tabs = [
  { id: 'fixed', label: 'Cố định' },
  { id: 'monthly', label: 'Phát sinh theo tháng' }
]

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })

function emptyForm(date) {
  return {
    transactionDirection: 'expense',
    category: 'operating',
    itemName: '',
    amount: '',
    transactionDate: date,
    description: '',
    relatedRoomId: ''
  }
}

export default function Payments() {
  const { toast, confirm } = useNotification()
  const [thang, setThang] = useState(getCurrentMonthValue)
  const [ledgerData, setLedgerData] = useState({ transactions: [], fixedExpenses: [], rooms: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [revision, setRevision] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [modal, setModal] = useState(null)
  const [showBank, setShowBank] = useState(false)
  const [activeTab, setActiveTab] = useState('monthly')
  const [drafts, setDrafts] = useState({})
  const [formError, setFormError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const monthStart = `${thang}-01`

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    Promise.all([layDanhSachGiaoDich(monthStart), layDanhSachChiPhiCoDinh(), layDanhSachPhong()])
      .then(([transactions, fixedExpenses, rooms]) => {
        if (active) setLedgerData({ transactions, fixedExpenses, rooms: sortByRoomCode(rooms) })
      })
      .catch(err => {
        if (active) setError(err.message || 'Không thể tải dữ liệu sổ quỹ')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => { active = false }
  }, [monthStart, revision])

  useEffect(() => {
    const handleRealtimeEvent = ({ detail }) => {
      const eventName = detail?.eventName
      if (eventName?.startsWith('transaction.') || eventName?.startsWith('fixed-expense.')) {
        setRevision(value => value + 1)
      }
    }
    window.addEventListener('realtime-event', handleRealtimeEvent)
    return () => window.removeEventListener('realtime-event', handleRealtimeEvent)
  }, [])

  const openAdd = () => {
    const today = new Date()
    const currentMonth = getCurrentMonthValue(today)
    const date = thang === currentMonth ? `${thang}-${String(today.getDate()).padStart(2, '0')}` : monthStart
    setDrafts({ monthly: emptyForm(date), fixed: emptyForm(date) })
    setActiveTab('monthly')
    setFormError(null)
    setModal({ isEditing: false })
  }

  const openEdit = (row) => {
    const tab = row.fixedExpenseId ? 'fixed' : 'monthly'
    const fixedExpense = ledgerData.fixedExpenses.find(item => item.fixedExpenseId === row.fixedExpenseId)
    setDrafts({
      [tab]: {
        transactionDirection: row.transactionDirection,
        category: row.category,
        itemName: row.itemName || '',
        amount: row.transactionId ? String(row.amount) : '',
        transactionDate: row.transactionDate,
        description: row.description || '',
        relatedRoomId: row.relatedRoomId || ''
      }
    })
    setActiveTab(tab)
    setFormError(null)
    setModal({
      isEditing: true,
      transactionId: row.transactionId,
      fixedExpenseId: row.fixedExpenseId,
      fixedExpense,
      fixedExpenseName: fixedExpense?.name
    })
  }

  const isFixed = activeTab === 'fixed'
  const form = drafts[activeTab]
  const isRenaming = modal?.fixedExpense && modal.fixedExpenseName.trim() !== modal.fixedExpense.name
  const updateForm = (fields) => setDrafts({ ...drafts, [activeTab]: { ...form, ...fields } })
  const switchTab = (id) => {
    setActiveTab(id)
    setFormError(null)
  }
  const reload = () => setRevision(value => value + 1)

  const submit = async (event) => {
    event.preventDefault()
    const itemName = form.itemName.trim()
    const amount = Number(form.amount)
    if (!itemName || !Number.isFinite(amount) || amount <= 0) {
      setFormError('Vui lòng nhập tên khoản thu chi và số tiền lớn hơn 0.')
      return
    }
    if (isRenaming || submitting) return

    setSubmitting(true)
    setFormError(null)
    const payload = {
      ...form,
      itemName,
      amount,
      description: form.description.trim() || null,
      relatedRoomId: form.transactionDirection === 'income' && form.relatedRoomId ? Number(form.relatedRoomId) : null
    }

    try {
      if (modal.transactionId) {
        await suaGiaoDichPhatSinh(modal.transactionId, payload)
      } else {
        await themGiaoDichPhatSinh({
          ...payload,
          fixedExpenseId: modal.fixedExpenseId,
          createFixedExpense: isFixed && !modal.isEditing
        })
      }

      setModal(null)
      setThang(form.transactionDate.slice(0, 7))
      reload()
      toast.success(isFixed && !modal.isEditing ? 'Đã thêm khoản chi cố định.' : 'Đã lưu giao dịch.')
    } catch (err) {
      setFormError(err.message || 'Không thể lưu giao dịch thu chi.')
    } finally {
      setSubmitting(false)
    }
  }

  const deleteTransaction = async (row) => {
    if (!await confirm(`Bạn có chắc muốn xóa giao dịch “${row.itemName || 'Giao dịch phát sinh'}”?`, 'Xác nhận xóa giao dịch')) return
    try {
      await xoaGiaoDichPhatSinh(row.transactionId)
      reload()
      toast.success('Đã xóa giao dịch.')
    } catch (err) {
      toast.error(err.message || 'Không thể xóa giao dịch.')
    }
  }

  const renameFixedExpense = async () => {
    const name = modal.fixedExpenseName.trim()
    if (!name) {
      setFormError('Vui lòng nhập tên khoản chi cố định.')
      return
    }

    setSubmitting(true)
    setFormError(null)
    try {
      await doiTenChiPhiCoDinh(modal.fixedExpenseId, name)
      setModal({ ...modal, fixedExpense: { ...modal.fixedExpense, name }, fixedExpenseName: name })
      updateForm({ itemName: name })
      reload()
      toast.success('Đã đổi tên khoản cố định.')
    } catch (err) {
      setFormError(err.message || 'Không thể đổi tên khoản cố định.')
    } finally {
      setSubmitting(false)
    }
  }

  const archiveFixedExpense = async () => {
    setSubmitting(true)
    try {
      const approved = await confirm(
        'Khoản này sẽ biến mất khỏi các tháng chưa ghi chi phí. Các giao dịch đã ghi vẫn nằm trong sổ quỹ.',
        'Ngừng theo dõi khoản cố định'
      )
      if (!approved) return
      await ngungTheoDoiChiPhiCoDinh(modal.fixedExpenseId)
      setModal(null)
      reload()
      toast.success('Đã ngừng theo dõi khoản cố định.')
    } catch (err) {
      setFormError(err.message || 'Không thể ngừng theo dõi khoản cố định.')
    } finally {
      setSubmitting(false)
    }
  }

  const recordedFixed = ledgerData.transactions.filter(tx => tx.fixedExpenseId)
  const activeFixed = ledgerData.fixedExpenses.filter(item => item.startsOn <= monthStart)
  const fixedRows = activeFixed.flatMap(item => {
    const recorded = recordedFixed.filter(tx => tx.fixedExpenseId === item.fixedExpenseId)
    return recorded.length
      ? recorded.map(tx => ({ ...tx, itemName: item.name }))
      : [{
          fixedExpenseId: item.fixedExpenseId,
          itemName: item.name,
          transactionDirection: 'expense',
          category: 'operating',
          transactionDate: monthStart
        }]
  })
  const archivedRows = recordedFixed.filter(tx => !activeFixed.some(item => item.fixedExpenseId === tx.fixedExpenseId))
  const monthlyRows = sortByRoomCode(
    ledgerData.transactions.filter(tx => !tx.fixedExpenseId),
    tx => tx.relatedRoomCode
  )
  const rows = [...fixedRows, ...archivedRows, ...monthlyRows]
  const query = searchQuery.trim().toLocaleLowerCase('vi-VN')
  const filteredRows = rows.filter(row =>
    [row.itemName, row.description, row.relatedRoomCode].some(value => value?.toLocaleLowerCase('vi-VN').includes(query)) || !query
  )
  const [year, month] = thang.split('-').map(Number)
  const monthEnd = `${thang}-${new Date(year, month, 0).getDate()}`

  return (
    <div className="page-body">
      <div className="payments-header">
        <div>
          <h1>Thu Chi Tháng</h1>
          <p className="subtitle">Quản lý các khoản thu chi vận hành của nhà trọ</p>
        </div>
        {!showBank && (
          <div className="payments-header-actions">
            <div className="month-picker-container">
              <MonthInput
                className="month-input"
                aria-label="Tháng ghi sổ"
                value={thang}
                onChange={setThang}
              />
            </div>
            <button className="btn btn-primary" onClick={openAdd}>
              <Plus size={18} />
              <span>Ghi chép thu chi</span>
            </button>
          </div>
        )}
      </div>

      <div className="payments-toolbar">
        <div className="filter-tabs">
          <button type="button" className={`filter-tab ${!showBank ? 'active' : ''}`} aria-pressed={!showBank}
            onClick={() => setShowBank(false)}>Sổ Quỹ Thu Chi ({rows.length})</button>
          <button type="button" className={`filter-tab ${showBank ? 'active' : ''}`} aria-pressed={showBank}
            onClick={() => setShowBank(true)}>Ngân Hàng SePay</button>
        </div>
        {!showBank && (
          <div className="search-box">
            <Search size={18} className="search-icon" />
            <input
              type="search"
              aria-label="Tìm khoản thu chi"
              placeholder="Tìm theo khoản thu chi, phòng..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>
        )}
      </div>

      {showBank ? (
        <BankTransactions />
      ) : error ? (
        <div className="error-alert" role="alert">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      ) : loading ? (
        <div className="loading-container">
          <Loader2 className="spinner" size={36} />
          <span>Đang tải sổ quỹ...</span>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="payments-empty-state">
          <History size={64} className="empty-icon" />
          <h3>{query ? 'Không tìm thấy khoản thu chi phù hợp' : 'Chưa có khoản thu chi nào trong tháng'}</h3>
        </div>
      ) : (
        <div className="table-container">
          <table className="responsive-table custom-table">
            <thead>
              <tr>
                <th>Khoản thu/chi</th>
                <th>Phòng</th>
                <th>Số tiền</th>
                <th>Ngày phát sinh</th>
                <th>Ghi chú</th>
                <th style={{ textAlign: 'right' }}>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map(row => {
                const isIncome = row.transactionDirection === 'income'
                return (
                  <tr key={row.transactionId ?? `fixed-${row.fixedExpenseId}`}>
                    <td data-label="Khoản thu/chi">
                      <div className="ledger-item-cell">
                        <div className={`dir-icon-bg ${isIncome ? 'income' : 'expense'}`} title={isIncome ? 'Thu nhập' : 'Chi phí'}>
                          {isIncome ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                        </div>
                        <div>
                          <strong>{row.itemName || 'Giao dịch phát sinh'}</strong>
                          {row.fixedExpenseId && <div className="fixed-ledger-hint">Cố định theo tháng</div>}
                        </div>
                      </div>
                    </td>
                    <td data-label="Phòng">{row.relatedRoomCode || <span className="text-muted">—</span>}</td>
                    <td data-label="Số tiền">
                      {row.transactionId ? (
                        <strong className={isIncome ? 'text-success' : 'text-danger'}>{isIncome ? '+' : '-'}{currency.format(row.amount)}</strong>
                      ) : <span className="text-muted">Chưa ghi</span>}
                    </td>
                    <td data-label="Ngày phát sinh" className="date-cell">{row.transactionId ? new Date(row.transactionDate + 'T00:00:00').toLocaleDateString('vi-VN') : '—'}</td>
                    <td data-label="Ghi chú"><span className="desc-cell-txt">{row.description || <span className="text-muted">—</span>}</span></td>
                    <td data-label="Thao tác" style={{ textAlign: 'right' }}>
                      <div className="invoice-actions-flex">
                        <button
                          className="btn-card-edit"
                          onClick={() => openEdit(row)}
                          aria-label={row.transactionId ? 'Sửa bản ghi' : 'Ghi chi phí tháng này'}
                          title={row.transactionId ? 'Sửa bản ghi' : 'Ghi chi phí tháng này'}
                        >
                          {row.transactionId ? <Edit3 size={15} /> : <Plus size={15} />}
                        </button>
                        {row.transactionId && (
                          <button className="btn-card-edit btn-danger-icon" onClick={() => deleteTransaction(row)} aria-label="Xóa bản ghi" title="Xóa bản ghi">
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {modal && (
        <div className="modal-overlay">
          <div className="modal-content ledger-modal" role="dialog" aria-modal="true" aria-labelledby="ledger-modal-title">
            <div className="modal-header">
              <span className="modal-title" id="ledger-modal-title">
                {modal.transactionId ? 'Cập nhật giao dịch thu chi' : modal.isEditing ? 'Ghi chi phí cố định' : 'Ghi chép thu chi phát sinh'}
              </span>
              <button className="btn-close-modal" aria-label="Đóng" disabled={submitting} onClick={() => setModal(null)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={submit}>
              <div className="modal-body">
                {!modal.isEditing && (
                  <div className="ledger-tabs filter-tabs" role="tablist" aria-label="Loại ghi chép">
                    {tabs.map(({ id, label }, index) => (
                      <button
                        key={id}
                        id={`ledger-tab-${id}`}
                        type="button"
                        role="tab"
                        className={`filter-tab ${activeTab === id ? 'active' : ''}`}
                        aria-selected={activeTab === id}
                        aria-controls="ledger-tab-panel"
                        tabIndex={activeTab === id ? 0 : -1}
                        disabled={submitting}
                        onClick={() => switchTab(id)}
                        onKeyDown={(event) => {
                          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                          event.preventDefault()
                          const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs[1 - index]
                          switchTab(next.id)
                          document.getElementById(`ledger-tab-${next.id}`)?.focus()
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <div
                  id="ledger-tab-panel"
                  role={modal.isEditing ? undefined : 'tabpanel'}
                  aria-labelledby={modal.isEditing ? undefined : `ledger-tab-${activeTab}`}
                >
                  {formError && (
                    <div className="error-alert" role="alert">
                      <AlertCircle size={18} />
                      <span>{formError}</span>
                    </div>
                  )}

                  {!isFixed && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="tx-dir">Loại phát sinh</label>
                      <select
                        id="tx-dir"
                        className="form-control"
                        value={form.transactionDirection}
                        onChange={(event) => updateForm({
                          transactionDirection: event.target.value,
                          relatedRoomId: event.target.value === 'income' ? form.relatedRoomId : ''
                        })}
                      >
                        <option value="expense">Chi tiền</option>
                        <option value="income">Thu tiền</option>
                      </select>
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label" htmlFor="tx-name">{isFixed ? 'Tên khoản chi cố định' : 'Tên khoản thu/chi phát sinh'} *</label>
                    <div className="ledger-name-field">
                      <input
                        type="text"
                        id="tx-name"
                        className="form-control"
                        placeholder={isFixed ? 'Ví dụ: Internet, bảo trì thang máy...' : 'Ví dụ: Thay bóng đèn, thu bán ve chai...'}
                        required
                        maxLength={255}
                        readOnly={isFixed && modal.isEditing && !modal.fixedExpense}
                        value={modal.fixedExpense ? modal.fixedExpenseName : form.itemName}
                        onChange={(event) => {
                          if (modal.fixedExpense) setModal({ ...modal, fixedExpenseName: event.target.value })
                          else updateForm({ itemName: event.target.value })
                        }}
                      />
                      {isRenaming && (
                        <button type="button" className="btn btn-secondary" disabled={submitting} onClick={renameFixedExpense}>
                          Lưu tên
                        </button>
                      )}
                    </div>
                    {isFixed && !modal.isEditing && <span className="form-help">Khoản này sẽ xuất hiện từ tháng đang chọn. Bạn nhập số tiền thực tế cho từng tháng.</span>}
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="tx-amount">Số tiền (VND) *</label>
                      <input type="number" id="tx-amount" className="form-control" required min="1"
                        value={form.amount} onChange={(event) => updateForm({ amount: event.target.value })} />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="tx-date">Ngày phát sinh *</label>
                      <DateInput key={activeTab} id="tx-date" className="form-control" required
                        min={isFixed ? monthStart : undefined} max={isFixed ? monthEnd : undefined}
                        value={form.transactionDate} onChange={transactionDate => updateForm({ transactionDate })} />
                    </div>
                  </div>

                  {form.transactionDirection === 'income' && (
                    <div className="form-group">
                      <label className="form-label" htmlFor="tx-room">Liên kết phòng trọ (nếu có)</label>
                      <select id="tx-room" className="form-control" value={form.relatedRoomId}
                        onChange={(event) => updateForm({ relatedRoomId: event.target.value })}>
                        <option value="">Không liên kết</option>
                        {ledgerData.rooms.map(room => <option key={room.roomId} value={room.roomId}>{room.roomCode}</option>)}
                      </select>
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label" htmlFor="tx-desc">Ghi chú</label>
                    <input type="text" id="tx-desc" className="form-control"
                      value={form.description} onChange={(event) => updateForm({ description: event.target.value })} />
                  </div>
                  {modal.fixedExpense && (
                    <button type="button" className="btn btn-secondary ledger-archive" disabled={submitting} onClick={archiveFixedExpense}>
                      Ngừng theo dõi
                    </button>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" disabled={submitting} onClick={() => setModal(null)}>
                  Hủy
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting || isRenaming}>
                  {submitting ? 'Đang xử lý...' : isFixed && !modal.isEditing ? 'Thêm chi phí cố định' : 'Lưu giao dịch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
