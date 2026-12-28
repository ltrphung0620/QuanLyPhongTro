import { MonthInput } from '../components/CalendarInput'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import { 
  TrendingUp, 
  TrendingDown, 
  DollarSign, 
  Home, 
  Zap, 
  Receipt, 
  FileText, 
  Users, 
  AlertCircle, 
  CheckCircle2, 
  Clock,
  ArrowRight
} from 'lucide-react'
import { layBaoCaoThang, layDanhSachPhong } from '../api'
import './Dashboard.css'
import { getCurrentMonthValue } from '../utils/month'
import { sortByRoomCode } from '../utils/roomSort'
import { summarizeInvoices } from '../utils/invoicePayment'
import { useAuth } from '../context/AuthContext'

export default function Dashboard() {
  const { user } = useAuth()
  const [thang, setThang] = useState(getCurrentMonthValue)
  
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  
  const [stats, setStats] = useState({
    doanhThu: 0,
    paidInvoicesRevenue: 0,
    depositRevenue: 0,
    extraIncome: 0,
    chiPhi: 0,
    loiNhuan: 0,
    tongPhong: 0,
    phongDaThue: 0,
    tileLapDay: 0,
    hoaDonDaThanhToan: 0,
    tongSoHoaDon: 0,
    tongTienDaThu: 0,
    tongTienChuaThu: 0,
    danhSachChuaThu: []
  })
  
  const [danhSachPhong, setDanhSachPhong] = useState([])

  const latestRequest = useRef(null)
  const taiDuLieu = useCallback(async () => {
    const request = Symbol()
    latestRequest.current = request
    setLoading(true)
    setError(null)
    try {
      const [baoCao, DSPhong] = await Promise.all([
        layBaoCaoThang(thang),
        layDanhSachPhong()
      ])
      
      if (request !== latestRequest.current) return
      setDanhSachPhong(sortByRoomCode(DSPhong))
      
      // Calculate room occupancy
      const tongPhong = DSPhong.length
      const phongDaThue = DSPhong.filter(p => (p.status || '').toLowerCase() === 'occupied' || p.isOccupied === true).length
      const tileLapDay = tongPhong > 0 ? Math.round((phongDaThue / tongPhong) * 100) : 0
      
      const payment = summarizeInvoices(baoCao.trangThaiThanhToan || [])
      const depositRevenue = baoCao.doanhThu?.depositRevenue ?? 0
      const extraIncome = baoCao.doanhThu?.extraIncome ?? 0
      const resolveRoomCode = (id) => DSPhong.find(p => p.roomId === id)?.roomCode || `Phòng #${id}`
      setStats({
        ...payment,
        danhSachChuaThu: sortByRoomCode(payment.danhSachChuaThu, h => resolveRoomCode(h.roomId)),
        doanhThu: payment.tongTienDaThu + depositRevenue + extraIncome,
        paidInvoicesRevenue: payment.tongTienDaThu,
        depositRevenue,
        extraIncome,
        chiPhi: baoCao.chiPhi?.totalExpense ?? 0,
        loiNhuan: baoCao.loiNhuan?.profitLoss ?? 0,
        tongPhong,
        phongDaThue,
        tileLapDay
      })
    } catch (err) {
      if (request !== latestRequest.current) return
      console.error(err)
      setError(err.message || 'Không thể tải báo cáo cho tháng này')
    } finally {
      if (request === latestRequest.current) setLoading(false)
    }
  }, [thang])

  useEffect(() => {
    const timer = setTimeout(taiDuLieu, 0)
    window.addEventListener('realtime-event', taiDuLieu)
    return () => {
      clearTimeout(timer)
      latestRequest.current = null
      window.removeEventListener('realtime-event', taiDuLieu)
    }
  }, [taiDuLieu])

  const dinhDangTien = (so) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(so)
  }

  const activeOrganization = user?.activeOrganization || user?.organization
  const orgIdentity = `${activeOrganization?.name || ''} ${activeOrganization?.code || ''}`.toLowerCase()
  const isNhaTro110 = orgIdentity.includes('110')
  const splitProfitAmount = Math.round(stats.loiNhuan / 2)
  const cashBalance = stats.doanhThu - stats.chiPhi

  const timTenPhong = (roomId) => {
    const phong = danhSachPhong.find(p => p.roomId === roomId)
    return phong ? phong.roomCode : `Phòng #${roomId}`
  }

  // Calculate percentage of money collected
  const totalInvoiceAmount = stats.tongTienDaThu + stats.tongTienChuaThu
  const tileThuTien = totalInvoiceAmount > 0
    ? Math.min(stats.tongTienChuaThu > 0 ? 99.9 : 100, Math.round(stats.tongTienDaThu / totalInvoiceAmount * 1000) / 10)
    : 0

  return (
    <div className="page-body dashboard-page">
      <div className="dashboard-header-bar">
        <div className="header-title-section">
          <h1>Tổng Quan</h1>
          <p className="subtitle">Báo cáo hoạt động kinh doanh nhà trọ</p>
        </div>
        
        <div className="month-picker-container">
          <label htmlFor="month-select" className="month-label">Chọn kỳ báo cáo:</label>
          <MonthInput
            id="month-select" 
            className="month-input"
            value={thang} 
            onChange={setThang}
          />
        </div>
      </div>

      {error && (
        <div className="error-alert">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      )}

      {error ? null : loading ? (
        <div className="loading-container">
          <div className="spinner"></div>
          <span>Đang tải báo cáo phân tích...</span>
        </div>
      ) : (
        <>
          {/* Quick Actions Grid */}
          <div className="quick-actions-bar">
            <h3>Phím tắt nghiệp vụ</h3>
            <div className="actions-grid">
              <Link to="/meter-readings" className="action-button-card">
                <div className="action-icon-wrapper">
                  <Zap size={20} />
                </div>
                <div className="action-text">
                  <h4>Ghi số điện nước</h4>
                  <span>Nhập chỉ số tháng mới</span>
                </div>
                <ArrowRight size={16} className="arrow-hover" />
              </Link>

              <Link to={`/invoices?month=${thang}`} className="action-button-card">
                <div className="action-icon-wrapper">
                  <Receipt size={20} />
                </div>
                <div className="action-text">
                  <h4>Xuất hóa đơn</h4>
                  <span>Tính tiền và lập hóa đơn</span>
                </div>
                <ArrowRight size={16} className="arrow-hover" />
              </Link>

              <Link to="/contracts" className="action-button-card">
                <div className="action-icon-wrapper">
                  <FileText size={20} />
                </div>
                <div className="action-text">
                  <h4>Hợp đồng mới</h4>
                  <span>Soạn thảo hợp đồng thuê</span>
                </div>
                <ArrowRight size={16} className="arrow-hover" />
              </Link>

              <Link to="/tenants" className="action-button-card">
                <div className="action-icon-wrapper">
                  <Users size={20} />
                </div>
                <div className="action-text">
                  <h4>Khách thuê</h4>
                  <span>Quản lý danh sách khách</span>
                </div>
                <ArrowRight size={16} className="arrow-hover" />
              </Link>
            </div>
          </div>

          {/* Stats Summary Cards */}
          <div className="stat-grid">
            <div className="dashboard-card stat-card">
              <div className="stat-header">
                <span className="stat-title">Tổng thực thu</span>
                <div className="stat-icon-bg revenue">
                  <TrendingUp size={18} />
                </div>
              </div>
              <div className="stat-value">{dinhDangTien(stats.doanhThu)}</div>
              <dl className="stat-receipts">
                <div><dt>Hóa đơn</dt><dd>{dinhDangTien(stats.paidInvoicesRevenue)}</dd></div>
                <div><dt>Tiền cọc</dt><dd>{dinhDangTien(stats.depositRevenue)}</dd></div>
                <div><dt>Phát sinh</dt><dd>{dinhDangTien(stats.extraIncome)}</dd></div>
              </dl>
            </div>

            <div className="dashboard-card stat-card">
              <div className="stat-header">
                <span className="stat-title">Chi Phí Phát Sinh</span>
                <div className="stat-icon-bg expense">
                  <TrendingDown size={18} />
                </div>
              </div>
              <div className="stat-value">{dinhDangTien(stats.chiPhi)}</div>
              <div className="stat-breakdown">
                <span>Chi phí quản lý & vận hành</span>
              </div>
            </div>

            <div className="dashboard-card stat-card">
              <div className="stat-header">
                <span className="stat-title">{isNhaTro110 ? 'Chia lợi nhuận dự tính' : 'Chênh lệch thu chi'}</span>
                <div className={`stat-icon-bg profit ${(isNhaTro110 ? stats.loiNhuan : cashBalance) >= 0 ? 'positive' : 'negative'}`}>
                  <DollarSign size={18} />
                </div>
              </div>
              {isNhaTro110 ? (
                <div className="profit-split-list">
                  <div className="profit-split-row">
                    <span>Gđ Nam-Loan</span>
                    <strong>{dinhDangTien(splitProfitAmount)}</strong>
                  </div>
                  <div className="profit-split-row">
                    <span>Ông bà</span>
                    <strong>{dinhDangTien(stats.loiNhuan - splitProfitAmount)}</strong>
                  </div>
                </div>
              ) : (
                <>
                  <div className="stat-value">{dinhDangTien(cashBalance)}</div>
                  <div className="stat-breakdown">
                    <span>Thực thu gồm tiền cọc, trừ chi phí</span>
                  </div>
                </>
              )}
            </div>

            <div className="dashboard-card stat-card">
              <div className="stat-header">
                <span className="stat-title">Lấp đầy hiện tại</span>
                <div className="stat-icon-bg occupancy">
                  <Home size={18} />
                </div>
              </div>
              <div className="stat-value">{stats.tileLapDay}%</div>
              <div className="stat-breakdown">
                <span>Đã thuê {stats.phongDaThue}/{stats.tongPhong} phòng</span>
              </div>
            </div>
          </div>

          {/* Detailed Row */}
          <div className="dashboard-detail-row">
            {/* Payment Collection Progress */}
            <div className="dashboard-card collection-card">
              <h3 className="section-title">Tiến Độ Thu Tiền Hóa Đơn</h3>
              <div className="collection-progress-container">
                <div className="progress-ring-section">
                  <div className="progress-bar-linear">
                    <div className="progress-bar-fill" style={{ width: `${tileThuTien}%` }}></div>
                  </div>
                  <div className="progress-percentage-label">
                    <span>Đã thu <strong>{tileThuTien.toLocaleString('vi-VN')}%</strong> tổng tiền</span>
                  </div>
                </div>

                <div className="collection-breakdown-grid">
                  <div className="breakdown-item">
                    <span className="breakdown-label">Tổng tiền đã thu:</span>
                    <span className="breakdown-value text-success">{dinhDangTien(stats.tongTienDaThu)}</span>
                  </div>
                  <div className="breakdown-item">
                    <span className="breakdown-label">Tổng tiền chưa thu:</span>
                    <span className="breakdown-value text-warning">{dinhDangTien(stats.tongTienChuaThu)}</span>
                  </div>
                  <div className="breakdown-item">
                    <span className="breakdown-label">Hóa đơn đã thu đủ:</span>
                    <span className="breakdown-value">{stats.hoaDonDaThanhToan} / {stats.tongSoHoaDon}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Unpaid Invoices List */}
            <div className="dashboard-card unpaid-list-card">
              <div className="card-header-flex">
                <h3 className="section-title">Hóa đơn còn phải thu ({stats.danhSachChuaThu.length})</h3>
                <Link to={`/invoices?month=${thang}`} className="btn-link">Tất cả hóa đơn <ArrowRight size={14} /></Link>
              </div>

              {stats.danhSachChuaThu.length === 0 ? (
                <div className="empty-state">
                  <CheckCircle2 className="text-success" size={48} />
                  <h4>Tuyệt vời!</h4>
                  <p>Không có hóa đơn nào chưa thanh toán trong tháng này.</p>
                </div>
              ) : (
                <div className="unpaid-items-list">
                  {stats.danhSachChuaThu.slice(0, 5).map((hd) => (
                    <div className="unpaid-item" key={hd.invoiceId}>
                      <div className="unpaid-item-left">
                        <div className="room-badge">{timTenPhong(hd.roomId)}</div>
                        <div className="unpaid-item-info">
                          <h4>Mã thanh toán: {hd.paymentCode || `HD #${hd.invoiceId}`}</h4>
                          <span>{hd.invoiceType === 'final' ? 'Quyết toán' : 'Kỳ hóa đơn'}: {(hd.billingMonth || thang).slice(0, 7).split('-').reverse().join('/')}</span>
                        </div>
                      </div>
                      <div className="unpaid-item-right">
                        <span className="unpaid-amount">{dinhDangTien(hd.payment.remaining)}</span>
                        <span className="status-indicator-mini warning">
                          <Clock size={12} />
                          {hd.payment.state === 'partial' ? 'Thu thiếu' : 'Chưa thu'}
                        </span>
                      </div>
                    </div>
                  ))}
                  {stats.danhSachChuaThu.length > 5 && (
                    <div className="more-items-indicator">
                      và {stats.danhSachChuaThu.length - 5} hóa đơn khác còn phải thu.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
