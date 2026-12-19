import React, { useState, useEffect } from 'react'
import { 
  Zap, 
  Search, 
  Trash2, 
  X, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Calendar,
  Layers,
  FileText,
  Edit3,
  Camera,
  Eye
} from 'lucide-react'
import { 
  layChiSoThang, 
  layChiSoConThieu, 
  nhapChiSoDienNuoc, 
  nhapChiSoDienNuocBulk,
  previewChiSoDienNuoc, 
  xoaChiSoDienNuoc,
  layDanhSachHopDong,
  capNhatChiSoOriginal,
  uploadAnhChiSoOriginal,
  layAnhChiSoDien,
  docAnhCongToDien,
  layCauHinhGia
} from '../api'
import './MeterReadings.css'
import { useNotification } from '../context/NotificationContext'
import { getCurrentMonthValue } from '../utils/month'
import { sortByRoomCode } from '../utils/roomSort'

export default function MeterReadings() {
  const { toast, confirm } = useNotification()
  const [thang, setThang] = useState(getCurrentMonthValue)
  
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  
  const [recordedReadings, setRecordedReadings] = useState([])
  const [missingRooms, setMissingRooms] = useState([])
  const [activeContracts, setActiveContracts] = useState([])
  
  // Tab/Filter
  const [activeTab, setActiveTab] = useState('missing') // 'missing' or 'recorded'
  const [searchQuery, setSearchQuery] = useState('')
  
  // Log Reading Modal State
  const [modalOpen, setModalOpen] = useState(false)
  const [modalTarget, setModalTarget] = useState(null) // room object
  const [modalMonth, setModalMonth] = useState(null)
  const [previousReading, setPreviousReading] = useState(0)
  const [previousReadingLoading, setPreviousReadingLoading] = useState(false)
  const [currentReadingInput, setCurrentReadingInput] = useState('')
  const [modalError, setModalError] = useState(null)
  const [modalSubmitting, setModalSubmitting] = useState(false)

  // Edit Reading Modal State
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editTarget, setEditTarget] = useState(null) // reading object
  const [editReadingInput, setEditReadingInput] = useState('')
  const [editError, setEditError] = useState(null)
  const [editSubmitting, setEditSubmitting] = useState(false)

  // Image Preview Modal State
  const [previewImage, setPreviewImage] = useState(null)
  const [imageLoadingId, setImageLoadingId] = useState(null)
  const [imageZoomed, setImageZoomed] = useState(false)
  const imageUrl = previewImage?.url
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl) }, [imageUrl])
  
  // Image Upload State
  const [uploadingReadingId, setUploadingReadingId] = useState(null)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [selectedFileForUpload, setSelectedFileForUpload] = useState(null)
  const [selectedImageId, setSelectedImageId] = useState(null)
  const [selectedImageError, setSelectedImageError] = useState(null)
  const [ocrPreview, setOcrPreview] = useState(null)

  // Bulk Log Modal State
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [bulkInputs, setBulkInputs] = useState({})
  const [bulkError, setBulkError] = useState(null)
  const [bulkSubmitting, setBulkSubmitting] = useState(false)
  const [pricing, setPricing] = useState({ electricityUnitPrice: 3500 })

  const taiDuLieu = async () => {
    setLoading(true)
    setError(null)
    const formattedMonth = `${thang}-01`
    try {
      const [readings, missing, contracts, pricingData] = await Promise.all([
        layChiSoThang(formattedMonth),
        layChiSoConThieu(formattedMonth),
        layDanhSachHopDong('active'),
        layCauHinhGia()
      ])
      
      setRecordedReadings(sortByRoomCode(readings))
      setMissingRooms(sortByRoomCode(missing))
      setActiveContracts(sortByRoomCode(contracts))
      setPricing(pricingData)
    } catch (err) {
      console.error(err)
      setError(err.message || 'Không thể tải dữ liệu ghi số điện nước')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    taiDuLieu()
  }, [thang])

  // Get active contract for a room
  const timHopDongPhong = (roomId) => {
    return activeContracts.find(c => c.roomId === roomId)
  }

  // Open log reading modal and fetch previous reading using the preview API hack
  const handleOpenLogModal = async (room) => {
    setModalTarget(room)
    setModalMonth(thang)
    setCurrentReadingInput('')
    setModalError(null)
    setPreviousReading(0)
    setPreviousReadingLoading(true)
    setOcrLoading(false)
    setSelectedFileForUpload(null)
    setSelectedImageId(null)
    setSelectedImageError(null)
    setOcrPreview(null)
    setModalOpen(true)
    
    const contract = timHopDongPhong(room.roomId)
    if (!contract) {
      setModalError('Phòng này không có hợp đồng hoạt động. Vui lòng lập hợp đồng trước.')
      setPreviousReadingLoading(false)
      return
    }

    try {
      // Call preview API with a high number to extract the previous reading safely
      const preview = await previewChiSoDienNuoc({
        roomId: room.roomId,
        contractId: contract.contractId,
        billingMonth: `${thang}-01`,
        currentReading: 999999
      })
      setPreviousReading(preview.previousReading)
    } catch (err) {
      console.warn('Lỗi khi lấy chỉ số cũ:', err)
      // Check if already has data
      if (err.message && err.message.includes('Đã có dữ liệu')) {
        setModalError('Phòng này đã có chỉ số điện tháng này.')
      } else {
        // Fallback to 0 if new room/contract
        setPreviousReading(0)
      }
    } finally {
      setPreviousReadingLoading(false)
    }
  }

  // Handle submit reading
  const handleLogSubmit = async (e) => {
    e.preventDefault()
    setModalSubmitting(true)
    setModalError(null)

    const contract = timHopDongPhong(modalTarget.roomId)
    if (!contract || ocrLoading || (selectedFileForUpload && !selectedImageId)) {
      setModalSubmitting(false)
      return
    }
    const currentVal = parseInt(currentReadingInput)

    if (isNaN(currentVal) || currentVal < previousReading) {
      setModalError(`Chỉ số mới phải lớn hơn hoặc bằng chỉ số cũ (${previousReading})`)
      setModalSubmitting(false)
      return
    }

    
    const dto = {
      roomId: modalTarget.roomId,
      contractId: contract.contractId,
      billingMonth: `${modalMonth}-01`,
      currentReading: currentVal,
      imageId: selectedImageId
    }

    try {
      await nhapChiSoDienNuoc(dto)
      setSelectedFileForUpload(null)
      setSelectedImageId(null)
      setModalOpen(false)
      taiDuLieu()
    } catch (err) {
      console.error(err)
      setModalError(err.message || 'Lỗi khi lưu số điện')
    } finally {
      setModalSubmitting(false)
    }
  }

  // Handle open bulk modal
  const handleOpenBulkModal = () => {
    // Filter rooms that have active contracts (or contractId since we populated it)
    const roomsWithContracts = sortByRoomCode(missingRooms.filter(r => r.contractId > 0 || timHopDongPhong(r.roomId) !== undefined))
    if (roomsWithContracts.length === 0) {
      toast.error('Không có phòng nào có hợp đồng hiệu lực để nhập hàng loạt.')
      return
    }

    const initialInputs = {}
    roomsWithContracts.forEach(r => {
      initialInputs[r.roomId] = ''
    })
    setBulkInputs(initialInputs)
    setBulkError(null)
    setBulkModalOpen(true)
  }

  // Handle input change in bulk form
  const handleBulkInputChange = (roomId, val) => {
    setBulkInputs(prev => ({
      ...prev,
      [roomId]: val
    }))
  }

  // Handle submit bulk readings
  const handleBulkSubmit = async (e) => {
    e.preventDefault()
    setBulkError(null)
    setBulkSubmitting(true)

    const readingsList = []
    const roomsWithContracts = sortByRoomCode(missingRooms.filter(r => r.contractId > 0 || timHopDongPhong(r.roomId) !== undefined))

    for (const room of roomsWithContracts) {
      const inputVal = bulkInputs[room.roomId]
      // Skip empty inputs
      if (inputVal === undefined || inputVal === '') continue

      const currentVal = parseInt(inputVal)
      const contract = timHopDongPhong(room.roomId)
      const contractId = room.contractId || (contract ? contract.contractId : null)
      const prevReading = room.previousReading || 0

      if (isNaN(currentVal) || currentVal < prevReading) {
        setBulkError(`Số điện mới của phòng ${room.roomCode} phải lớn hơn hoặc bằng số cũ (${prevReading})`)
        setBulkSubmitting(false)
        return
      }

      if (!contractId) {
        setBulkError(`Không tìm thấy thông tin hợp đồng cho phòng ${room.roomCode}`)
        setBulkSubmitting(false)
        return
      }

      readingsList.push({
        roomId: room.roomId,
        contractId: contractId,
        currentReading: currentVal
      })
    }

    if (readingsList.length === 0) {
      setBulkError('Vui lòng nhập ít nhất một chỉ số điện mới.')
      setBulkSubmitting(false)
      return
    }

    try {
      await nhapChiSoDienNuocBulk({
        billingMonth: `${thang}-01`,
        readings: readingsList
      })
      setBulkModalOpen(false)
      toast.success(`Đã lưu thành công ${readingsList.length} chỉ số điện.`)
      taiDuLieu()
    } catch (err) {
      console.error(err)
      setBulkError(err.message || 'Lỗi khi lưu chỉ số hàng loạt')
    } finally {
      setBulkSubmitting(false)
    }
  }

  // Handle open edit reading modal
  const handleOpenEditModal = (reading) => {
    setEditTarget(reading)
    setEditReadingInput(String(reading.currentReading))
    setEditError(null)
    setEditModalOpen(true)
  }

  // Handle submit edit reading
  const handleEditSubmit = async (e) => {
    e.preventDefault()
    setEditError(null)
    setEditSubmitting(true)
    
    const newReading = parseInt(editReadingInput)
    if (isNaN(newReading) || newReading < editTarget.previousReading) {
      setEditError(`Chỉ số mới phải lớn hơn hoặc bằng chỉ số cũ (${editTarget.previousReading})`)
      setEditSubmitting(false)
      return
    }
    
    const dto = {
      meterReadingId: editTarget.meterReadingId,
      roomCode: editTarget.roomCode,
      billingMonth: editTarget.billingMonth,
      currentReading: newReading
    }
    
    try {
      await capNhatChiSoOriginal(dto)
      setEditModalOpen(false)
      taiDuLieu()
    } catch (err) {
      console.error(err)
      setEditError(err.message || 'Lỗi khi sửa chỉ số điện')
    } finally {
      setEditSubmitting(false)
    }
  }

  const openImage = (blob, roomCode, billingMonth) => {
    setImageZoomed(false)
    setPreviewImage({ url: URL.createObjectURL(blob), roomCode, billingMonth })
  }

  const viewReadingImage = async (reading) => {
    setImageLoadingId(reading.meterReadingId)
    try {
      const image = await layAnhChiSoDien(reading.meterReadingId)
      openImage(image, reading.roomCode, reading.billingMonth.slice(0, 7))
    } catch (err) {
      toast.error(err.message || 'Không thể mở ảnh công tơ')
    } finally {
      setImageLoadingId(null)
    }
  }

  const handleUploadImage = async (reading, file) => {
    if (!file) return
    setUploadingReadingId(reading.meterReadingId)
    try {
      await uploadAnhChiSoOriginal(reading.meterReadingId, file)
      toast.success('Đã lưu ảnh công tơ.')
      await taiDuLieu()
      const ocr = await docAnhCongToDien({ meterReadingId: reading.meterReadingId })
      if (!ocr.success || ocr.requiresManualConfirmation) {
        toast.warning(ocr.reason || 'Vui lòng đối chiếu chỉ số trong ảnh.')
        return
      }
      if (ocr.reading !== reading.currentReading && await confirm(
        `Ảnh phòng ${reading.roomCode} cho thấy chỉ số ${ocr.reading}. Cập nhật từ ${reading.currentReading} lên ${ocr.reading}?`,
        'Cập nhật chỉ số điện'
      )) {
        await capNhatChiSoOriginal({
          meterReadingId: reading.meterReadingId,
          roomCode: reading.roomCode,
          billingMonth: reading.billingMonth,
          currentReading: ocr.reading
        })
        await taiDuLieu()
      }
    } catch (err) {
      toast.error(err.message || 'Lỗi khi lưu hoặc đọc ảnh công tơ')
    } finally {
      setUploadingReadingId(null)
    }
  }

  const scanImage = async (file, imageId = null) => {
    setOcrLoading(true)
    setSelectedImageError(null)
    try {
      const result = await docAnhCongToDien({
        file: imageId ? null : file, imageId, roomId: modalTarget.roomId, billingMonth: `${modalMonth}-01`
      })
      setSelectedImageId(result.imageId)
      setOcrPreview(result)
      if (result.success && !result.requiresManualConfirmation) {
        setCurrentReadingInput(value => value === '' ? String(result.reading) : value)
      }
      if (!result.imageId) setSelectedImageError('Ảnh chưa được lưu tạm. Vui lòng chọn lại ảnh.')
    } catch (err) {
      setSelectedImageError(err.message || 'Không thể nhận dạng ảnh công tơ')
    } finally {
      setOcrLoading(false)
    }
  }

  const removeSelectedImage = () => {
    if (ocrPreview?.reading != null) {
      setCurrentReadingInput(value => value === String(ocrPreview.reading) ? '' : value)
    }
    setSelectedFileForUpload(null)
    setSelectedImageId(null)
    setSelectedImageError(null)
    setOcrPreview(null)
  }

  const handleOcrFileChange = (event) => {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    removeSelectedImage()
    setSelectedFileForUpload(file)
    scanImage(file)
  }

  // Handle delete reading
  const handleDeleteReading = async (id) => {
    const isConfirmed = await confirm('Bạn có chắc muốn xóa chỉ số điện đã ghi này? Việc này có thể ảnh hưởng đến hóa đơn chưa thu.', 'Xác nhận xóa chỉ số')
    if (!isConfirmed) return
    
    try {
      await xoaChiSoDienNuoc(id)
      taiDuLieu()
      toast.success('Đã xóa chỉ số thành công.')
    } catch (err) {
      console.error(err)
      toast.error(err.message || 'Lỗi khi xóa chỉ số')
    }
  }

  const dinhDangTien = (so) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(so)
  }

  // Filter lists based on search query
  const filteredMissing = sortByRoomCode(missingRooms.filter(r => 
    (r.roomCode || '').toLowerCase().includes(searchQuery.toLowerCase())
  ))

  const filteredRecorded = sortByRoomCode(recordedReadings.filter(r => 
    (r.roomCode || '').toLowerCase().includes(searchQuery.toLowerCase())
  ))

  const inputReading = parseInt(currentReadingInput) || 0
  const consumedUnits = inputReading >= previousReading ? inputReading - previousReading : 0
  const electricPrice = pricing.electricityUnitPrice || 3500
  const totalAmount = consumedUnits * electricPrice

  return (
    <div className="page-body">
      <div className="meter-header">
        <div>
          <h1>Chỉ Số Điện</h1>
          <p className="subtitle">Chốt chỉ số điện của các phòng trọ hàng tháng để lập hóa đơn</p>
        </div>

        <div className="month-picker-container">
          <label htmlFor="month-select" className="month-label">Kỳ ghi chỉ số:</label>
          <input 
            type="month" 
            id="month-select" 
            className="month-input"
            value={thang} 
            onChange={(e) => setThang(e.target.value)} 
          />
        </div>
      </div>

      {/* Toolbar / Search & Tab Toggle */}
      <div className="meter-toolbar">
        <div className="filter-tabs">
          <button 
            className={`filter-tab ${activeTab === 'missing' ? 'active' : ''}`}
            onClick={() => setActiveTab('missing')}
          >
            Chưa ghi ({missingRooms.length})
          </button>
          <button 
            className={`filter-tab ${activeTab === 'recorded' ? 'active' : ''}`}
            onClick={() => setActiveTab('recorded')}
          >
            Đã ghi ({recordedReadings.length})
          </button>
        </div>

        <div className="search-box" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={18} className="search-icon" style={{ position: 'absolute', left: '12px' }} />
            <input 
              type="text" 
              placeholder="Tìm theo số phòng..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '36px' }}
            />
          </div>
          {activeTab === 'missing' && filteredMissing.length > 0 && (
            <button 
              type="button" 
              className="btn btn-primary"
              onClick={handleOpenBulkModal}
              style={{ whiteSpace: 'nowrap' }}
            >
              Nhập hàng loạt
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="error-alert">
          <AlertCircle size={20} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="loading-container">
          <Loader2 className="spinner" size={36} />
          <span>Đang tải số liệu công tơ...</span>
        </div>
      ) : (
        <>
          {activeTab === 'missing' ? (
            /* MISSING LIST */
            filteredMissing.length === 0 ? (
              <div className="meter-empty-state">
                <CheckCircle2 className="text-success" size={64} className="empty-icon" />
                <h3>Tất cả các phòng đã được ghi nhận!</h3>
                <p>Không còn phòng nào bị thiếu chỉ số điện trong kỳ này.</p>
              </div>
            ) : (
              <div className="meter-list-grid">
                {filteredMissing.map(room => {
                  const contract = timHopDongPhong(room.roomId)
                  return (
                    <div className="meter-room-card" key={room.roomId}>
                      <div className="card-top">
                        <span className="room-number">{room.roomCode}</span>
                        {contract ? (
                          <div className="tenant-name">
                            <span>Khách thuê: <strong>{contract.tenantName}</strong></span>
                          </div>
                        ) : (
                          <span className="text-danger-custom text-xs">Chưa có hợp đồng</span>
                        )}
                      </div>
                      
                      <div className="card-bottom">
                        <button 
                          className="btn btn-primary btn-full"
                          disabled={!contract}
                          onClick={() => handleOpenLogModal(room)}
                        >
                          Ghi số điện
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          ) : (
            /* RECORDED LIST */
            filteredRecorded.length === 0 ? (
              <div className="meter-empty-state">
                <Zap size={64} className="empty-icon" />
                <h3>Chưa có phòng nào được ghi số điện</h3>
                <p>Chọn tab "Chưa ghi" để bắt đầu cập nhật số liệu.</p>
              </div>
            ) : (
              <div className="table-container">
                <table className="custom-table">
                  <thead>
                    <tr>
                      <th>Phòng</th>
                      <th>Chỉ số cũ</th>
                      <th>Chỉ số mới</th>
                      <th>Tiêu thụ (kWh)</th>
                      <th>Đơn giá</th>
                      <th>Thành tiền</th>
                      <th>Ảnh công tơ</th>
                      <th>Ngày ghi</th>
                      <th style={{ textAlign: 'right' }}>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRecorded.map(r => (
                      <tr key={r.meterReadingId}>
                        <td><strong>{r.roomCode}</strong></td>
                        <td>{r.previousReading}</td>
                        <td>{r.currentReading}</td>
                        <td>
                          <span className="consumed-badge">{r.consumedUnits} kWh</span>
                        </td>
                        <td>{dinhDangTien(r.unitPrice)}</td>
                        <td><strong>{dinhDangTien(r.amount)}</strong></td>
                        <td>
                          <div className="meter-image-cell" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {r.meterImagePath ? (
                              <button 
                                type="button"
                                className="btn-view-image" 
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: '0.85rem', padding: 0 }}
                                disabled={imageLoadingId !== null}
                                onClick={() => viewReadingImage(r)}
                              >
                                <Eye size={14} /> {imageLoadingId === r.meterReadingId ? 'Đang mở…' : 'Xem ảnh'}
                              </button>
                            ) : null}
                            <label className="btn-upload-image-label" style={{ display: 'inline-flex', alignItems: 'center', cursor: 'pointer', color: 'var(--text-muted)', gap: '4px' }} title="Tải ảnh lên">
                              {uploadingReadingId === r.meterReadingId ? (
                                <Loader2 className="spinner" size={14} />
                              ) : (
                                <>
                                  <Camera size={14} />
                                  <span style={{ fontSize: '0.78rem' }}>{r.meterImagePath ? 'Thay ảnh' : 'Tải ảnh'}</span>
                                </>
                              )}
                              <input 
                                type="file" 
                                accept="image/*" 
                                style={{ display: 'none' }}
                                onChange={(e) => handleUploadImage(r, e.target.files[0])}
                                disabled={uploadingReadingId !== null}
                              />
                            </label>
                          </div>
                        </td>
                        <td>
                          <span className="date-cell">
                            {new Date(r.createdAt).toLocaleDateString('vi-VN')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                            <button 
                              className="btn btn-secondary btn-xs"
                              onClick={() => handleOpenEditModal(r)}
                              title="Sửa chỉ số"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button 
                              className="btn btn-danger btn-xs"
                              onClick={() => handleDeleteReading(r.meterReadingId)}
                              title="Xóa chỉ số"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </>
      )}

      {/* Log Reading Modal */}
      {modalOpen && modalTarget && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <span className="modal-title">Ghi Chỉ Số Điện Phòng {modalTarget.roomCode}</span>
              <button type="button" className="btn-close-modal" disabled={ocrLoading || modalSubmitting} onClick={() => setModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={handleLogSubmit}>
              <div className="modal-body">
                {modalError && (
                  <div className="error-alert">
                    <AlertCircle size={18} />
                    <span>{modalError}</span>
                  </div>
                )}

                <div className="checkout-tenant-summary-box" style={{ gridTemplateColumns: '1fr', gap: '4px' }}>
                  <p>Kỳ hóa đơn: <strong>Tháng {thang}</strong></p>
                  <p>Khách đại diện: <strong>{timHopDongPhong(modalTarget.roomId)?.tenantName}</strong></p>
                </div>

                {previousReadingLoading ? (
                  <div className="drawer-loading">
                    <Loader2 className="spinner" size={24} />
                    <span>Đang tải chỉ số điện cũ...</span>
                  </div>
                ) : (
                  <>
                    <div className="form-group">
                      <label className="form-label">Chỉ số điện cũ (Previous Reading)</label>
                      <input 
                        type="text" 
                        className="form-control" 
                        disabled 
                        value={previousReading} 
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" htmlFor="new-reading">Chỉ số điện mới hiện tại *</label>
                      <input 
                        type="number" 
                        id="new-reading" 
                        className="form-control"
                        required
                        autoFocus
                        min={previousReading}
                        placeholder={`Nhập số lớn hơn hoặc bằng ${previousReading}`}
                        value={currentReadingInput}
                        onChange={(e) => setCurrentReadingInput(e.target.value)}
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <Camera size={16} /> Tải ảnh chụp công tơ để quét bằng AI (Tùy chọn)
                      </label>
                      <div className="ocr-upload-box" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                        <input 
                          type="file" 
                          accept="image/*" 
                          id="ocr-file-input"
                          className="form-control"
                          onChange={handleOcrFileChange}
                          disabled={ocrLoading || modalSubmitting}
                          style={{ flex: 1 }}
                        />
                        {ocrLoading && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', color: 'var(--accent)', fontWeight: 'bold' }}>
                            <Loader2 className="spinner" size={16} /> Đang quét...
                          </div>
                        )}
                      </div>
                    </div>

                    {selectedFileForUpload && (
                      <div className="ocr-preview-container">
                        <div className="meter-image-cell" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-secondary btn-xs"
                            onClick={() => openImage(selectedFileForUpload, modalTarget.roomCode, modalMonth)}>
                            <Eye size={14} /> Xem ảnh đã chọn
                          </button>
                          <span>{selectedFileForUpload.name}</span>
                          <button type="button" className="btn btn-secondary btn-xs" disabled={ocrLoading || modalSubmitting} onClick={removeSelectedImage}>
                            Bỏ ảnh
                          </button>
                        </div>
                        {selectedImageError && <p role="alert">{selectedImageError}</p>}
                        {ocrPreview?.reading != null && (
                          <p>
                            Số đọc được: <strong>{ocrPreview.rawDigits}</strong>
                            {ocrPreview.decimalDigitExcluded && ` · Phần thập phân: ${ocrPreview.decimalDigitExcluded}`}
                            {' · '}{ocrPreview.reading} kWh
                          </p>
                        )}
                        {ocrPreview?.reason && <p role="status">{ocrPreview.reason}</p>}
                        {ocrPreview?.success && !ocrPreview.requiresManualConfirmation && (
                          <button type="button" className="btn btn-secondary btn-xs"
                            onClick={() => setCurrentReadingInput(String(ocrPreview.reading))}>
                            Dùng số đề xuất
                          </button>
                        )}
                        {!ocrLoading && (selectedImageError || (ocrPreview && !ocrPreview.success)) && (
                          <button type="button" className="btn btn-secondary btn-xs"
                            onClick={() => scanImage(selectedFileForUpload, selectedImageId)}>
                            Thử đọc lại
                          </button>
                        )}
                      </div>
                    )}

                    {currentReadingInput !== '' && !modalError && (
                      <div className="reading-calc-preview">
                        <div className="calc-row">
                          <span>Sản lượng tiêu thụ:</span>
                          <strong>{consumedUnits} kWh</strong>
                        </div>
                        <div className="calc-row">
                          <span>Đơn giá:</span>
                          <span>{dinhDangTien(electricPrice)}/kWh</span>
                        </div>
                        <div className="calc-row total-row">
                          <span>Thành tiền dự kiến:</span>
                          <span>{dinhDangTien(totalAmount)}</span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="modal-footer">
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setModalOpen(false)}
                  disabled={modalSubmitting || ocrLoading}
                >
                  Hủy
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  disabled={modalSubmitting || previousReadingLoading || ocrLoading || (!!selectedFileForUpload && !selectedImageId)}
                >
                  {modalSubmitting ? 'Đang lưu...' : 'Ghi nhận số điện'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Edit Reading Modal */}
      {editModalOpen && editTarget && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <span className="modal-title">Sửa Chỉ Số Điện Phòng {editTarget.roomCode}</span>
              <button className="btn-close-modal" onClick={() => setEditModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={handleEditSubmit}>
              <div className="modal-body">
                {editError && (
                  <div className="error-alert">
                    <AlertCircle size={18} />
                    <span>{editError}</span>
                  </div>
                )}

                <div className="checkout-tenant-summary-box" style={{ gridTemplateColumns: '1fr', gap: '4px' }}>
                  <p>Kỳ hóa đơn: <strong>Tháng {thang}</strong></p>
                </div>

                <div className="form-group">
                  <label className="form-label">Chỉ số điện cũ (Previous Reading)</label>
                  <input 
                    type="text" 
                    className="form-control" 
                    disabled 
                    value={editTarget.previousReading} 
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-new-reading">Chỉ số điện mới hiện tại *</label>
                  <input 
                    type="number" 
                    id="edit-new-reading" 
                    className="form-control"
                    required
                    autoFocus
                    min={editTarget.previousReading}
                    value={editReadingInput}
                    onChange={(e) => setEditReadingInput(e.target.value)}
                  />
                </div>

                {editReadingInput !== '' && parseInt(editReadingInput) >= editTarget.previousReading && (
                  <div className="reading-calc-preview">
                    <div className="calc-row">
                      <span>Sản lượng tiêu thụ mới:</span>
                      <strong>{parseInt(editReadingInput) - editTarget.previousReading} kWh</strong>
                    </div>
                    <div className="calc-row">
                      <span>Đơn giá:</span>
                      <span>{dinhDangTien(editTarget.unitPrice)}/kWh</span>
                    </div>
                    <div className="calc-row total-row">
                      <span>Thành tiền mới:</span>
                      <span>{dinhDangTien((parseInt(editReadingInput) - editTarget.previousReading) * editTarget.unitPrice)}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="modal-footer">
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setEditModalOpen(false)}
                  disabled={editSubmitting}
                >
                  Hủy
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  disabled={editSubmitting}
                >
                  {editSubmitting ? 'Đang lưu...' : 'Lưu chỉ số điện'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {previewImage && (
        <div className="modal-overlay" onClick={() => setPreviewImage(null)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Ảnh công tơ"
            onClick={(event) => event.stopPropagation()} style={{ maxWidth: '900px', width: '94%' }}>
            <div className="modal-header">
              <span className="modal-title">
                Ảnh công tơ {previewImage.roomCode} · Kỳ {previewImage.billingMonth.split('-').reverse().join('/')}
              </span>
              <button type="button" className="btn-close-modal" aria-label="Đóng ảnh" onClick={() => setPreviewImage(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body" style={{ textAlign: 'center', padding: '16px' }}>
              <button type="button" className="btn btn-secondary btn-xs" onClick={() => setImageZoomed(!imageZoomed)}>
                {imageZoomed ? 'Thu ảnh về vừa khung' : 'Phóng to ảnh'}
              </button>
              <div style={{ overflow: 'auto', maxHeight: '65vh', marginTop: 12 }}>
                <img src={previewImage.url} alt={`Công tơ phòng ${previewImage.roomCode}`}
                  style={{ maxWidth: imageZoomed ? 'none' : '100%', maxHeight: imageZoomed ? 'none' : '60vh', objectFit: 'contain' }} />
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Bulk Log Reading Modal */}
      {bulkModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '800px', width: '95%' }}>
            <div className="modal-header">
              <span className="modal-title">Nhập Chỉ Số Điện Hàng Loạt - Tháng {thang}</span>
              <button className="btn-close-modal" onClick={() => setBulkModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            
            <form onSubmit={handleBulkSubmit}>
              <div className="modal-body">
                {bulkError && (
                  <div className="error-alert">
                    <AlertCircle size={18} />
                    <span>{bulkError}</span>
                  </div>
                )}

                <p style={{ marginBottom: '16px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  Nhập chỉ số điện mới cho các phòng dưới đây. Các ô trống sẽ được bỏ qua.
                </p>

                <div className="bulk-reading-table-container">
                  <table className="bulk-table">
                    <thead>
                      <tr>
                        <th>Phòng</th>
                        <th>Khách thuê</th>
                        <th>Chỉ số cũ</th>
                        <th>Chỉ số mới *</th>
                        <th>Tiêu thụ</th>
                        <th>Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortByRoomCode(missingRooms.filter(r => r.contractId > 0 || timHopDongPhong(r.roomId) !== undefined)).map(room => {
                        const prevReading = room.previousReading || 0
                        const currentInput = bulkInputs[room.roomId] || ''
                        const currentVal = parseInt(currentInput)
                        const consumed = !isNaN(currentVal) && currentVal >= prevReading ? currentVal - prevReading : 0
                        const amount = consumed * electricPrice
                        const tenantName = timHopDongPhong(room.roomId)?.tenantName || 'Khách thuê'

                        return (
                          <tr key={room.roomId}>
                            <td><strong>{room.roomCode}</strong></td>
                            <td>{tenantName}</td>
                            <td>{prevReading}</td>
                            <td>
                              <input
                                type="number"
                                className="bulk-input-field"
                                min={prevReading}
                                placeholder={`>= ${prevReading}`}
                                value={currentInput}
                                onChange={(e) => handleBulkInputChange(room.roomId, e.target.value)}
                              />
                            </td>
                            <td>
                              <span style={{ fontWeight: consumed > 0 ? '700' : 'normal', color: consumed > 0 ? 'var(--accent)' : 'var(--text-secondary)' }}>
                                {consumed} kWh
                              </span>
                            </td>
                            <td>
                              <strong>{dinhDangTien(amount)}</strong>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="modal-footer">
                <button 
                  type="button" 
                  className="btn btn-secondary" 
                  onClick={() => setBulkModalOpen(false)}
                  disabled={bulkSubmitting}
                >
                  Hủy
                </button>
                <button 
                  type="submit" 
                  className="btn btn-primary"
                  disabled={bulkSubmitting}
                >
                  {bulkSubmitting ? 'Đang lưu...' : 'Lưu tất cả'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

