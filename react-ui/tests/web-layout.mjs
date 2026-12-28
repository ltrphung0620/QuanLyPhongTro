import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { getPaymentSummary, getNextBillingMonth, summarizeInvoices } from '../src/utils/invoicePayment.js'

const names = ['Nguyễn Minh An', 'Trần Thu Hà', 'Lê Quốc Bảo', 'Phạm Khánh Linh', 'Võ Hải Nam', 'Đặng Ngọc Mai', 'Bùi Anh Khoa', 'Hoàng Thùy Dương']
const rooms = [220, 240, 250, 260, 280, 230, 250, 270, 260, 290].map((price, i) => ({
  roomId: i+1, roomCode: 'DM' + (i<5 ? 101+i : 196+i), listedPrice: price*10000, status: i<8 ? 'occupied' : 'vacant'
}))
const tenants = names.map((fullName, i) => ({tenantId:i+1,fullName, createdAt:'2026-12-01', cccd:'000000000000'}))
const contracts = names.map((tenantName,i) => ({
  contractId:i+1, roomId:i+1, tenantId:i+1, roomCode:rooms[i].roomCode, tenantName,
  startDate:'2026-12-01', expectedEndDate:'2027-11-30', status:'active', occupantCount:i%2+1,
  actualRoomPrice:rooms[i].listedPrice, trashFee:30000, depositPaidAmount:rooms[i].listedPrice,
  depositAmount:rooms[i].listedPrice, depositDebtAmount:0
}))
const invoices = contracts.map((c,i) => {
  const kwh = [78,116,93,148,128,65,102,159][i]
  const waterFee = [1,2,1,2,2,1,1,2][i]*50000
  return { ...c, invoiceType:'monthly', invoiceId:i+1, roomFee:c.actualRoomPrice, billingMonth:'2026-12-01',
    paymentCode:c.roomCode+'122026', fromDate:'2026-12-01', toDate:'2026-12-31',
    waterFee, extraFee:0, debtAmount:0, discountAmount:0, electricityFee:kwh*3500,
    previousReading:0, currentReading:kwh, consumedUnits:kwh,
    totalAmount:c.actualRoomPrice+kwh*3500+waterFee+30000,
    status:i===3?'paid':'unpaid', paidAmount:i===3?3238000:null }
})
assert.equal(getPaymentSummary({totalAmount:90,status:'paid'}).paid,90)
assert.equal(getPaymentSummary({totalAmount:90,status:'unpaid',paidAmount:90}).paid,0)
assert.equal(getPaymentSummary({totalAmount:90,status:'paid',paidAmount:140}).remaining,0)
assert.equal(getNextBillingMonth('2026-12-01'),'01/2027')
assert.equal(summarizeInvoices(invoices).tongTienChuaThu,20713500)

const out = '../artifacts/web-layout'
await mkdir(out,{recursive:true})
const server = await preview({configFile:false,preview:{host:'127.0.0.1',port:0,open:false},logLevel:'error'})
const base = 'http://127.0.0.1:'+server.httpServer.address().port
const browser = await chromium.launch()
const errors = []
const issues = []
const org = {id:1,code:'test',name:'Nhà trọ Demo',hasFullAccess:true,isActive:true}
const user = {role:'Admin',id:1,displayName:'Demo',username:'sample',email:'demo@example.test',organizations:[org],isActive:true}
const fixtures = {
  'Auth/me':user, Rooms:rooms, Tenants:tenants, Contracts:contracts, Invoices:invoices,
  'Contracts/active-by-room/DM101':contracts[0], 'Invoices/unpaid':invoices.filter(i=>i.status==='unpaid'),
  'Reports/monthly-revenue':{totalRevenue:43951500,paidInvoicesRevenue:23951500,depositRevenue:20000000,extraIncome:0},
  'Reports/monthly-expense':{totalExpense:0},'Reports/monthly-profit-loss':{profitLoss:43951500},
  'Reports/payment-status':invoices, 'Reports/sales-ledger':{rows:[{roomCode:'DM104',amount:3238000,description:'Thu tiền phòng DM104 tháng 12/2026',transactionDate:'2026-12-28',paymentMethod:'Tiền mặt'}]},
  'pricing-settings':{waterFeePerPerson:50000,electricityUnitPrice:3500,trashFee:30000,customServices:[{name:'Giữ xe',amount:120000,chargeUnit:'month'}]},
  MeterReadings:invoices.map(i=>({...i,meterReadingId:i.invoiceId,unitPrice:3500,amount:i.electricityFee,createdAt:'2026-12-28'})),
  'MeterReadings/missing':[], 'tenant/invoices':[invoices[3]],
  Transactions:[{transactionId:1,transactionDirection:'income',category:'operating',itemName:'Thu thêm',amount:20000,relatedRoomCode:'DM101',transactionDate:'2027-03-10'}],
  'Transactions/fixed-expenses':[{fixedExpenseId:7,name:'Internet',startsOn:'2020-01-01'}],
  'Payments/transactions':[
    {paymentTransactionId:1,transferType:'out',transferAmount:50000,transactionDate:'2026-12-15',processStatus:'ignored'},
    {paymentTransactionId:2,transferType:'in',transferAmount:2553000,transactionDate:'2026-12-15',content:'DM101',processStatus:'pending'}
  ],
  'support/conversation':{supportConversationId:1,messages:[]}, 'support/conversations/1/messages':{items:[],hasMore:false},
  'super-admin/organizations':[org], 'super-admin/admins':[{...user,id:2}],
}
fixtures['tenant/meter-readings']=[fixtures.MeterReadings[3]]
const widths=[320,390,540,768,820,1024,1100,1180,1200,1280,1440,1920]
async function fixturePage(options={}) {
  const context=await browser.newContext({locale:'en-US', ...options})
  await context.addInitScript(()=>{
    if (location.pathname !== '/login') localStorage.setItem('token','synthetic')
    else localStorage.removeItem('token')
    localStorage.setItem('activeOrganizationId','1')
  })
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.pathname==='/api/Invoices/images.zip')return route.fulfill({body:Buffer.from('fixture'),contentType:'application/zip'})
    if(url.pathname.startsWith('/api/'))return route.fulfill({json:fixtures[url.pathname.slice(5)]??[]})
    if(url.origin!==base||url.pathname.startsWith('/hubs'))return route.abort()
    return route.continue()
  })
  const page=await context.newPage()
  page.setDefaultTimeout(4500)
  page.on('pageerror',err=>errors.push(err.message))
  return page
}
try {
  const page=await fixturePage()
  const check=async (name, selector, sizes=widths)=>{
    await page.locator(selector).first().waitFor()
    for(const width of sizes){
      await page.setViewportSize({width,height:920})
      await page.mouse.move(width - 5, 120)
      const overflow=await page.evaluate(()=>{
        const bad=[]
        for(const el of document.querySelectorAll('html,.header,.main-content,.main-content *')){
          if(!el.clientWidth || el.matches('input,select,textarea,svg,svg *,[hidden]'))continue
          if(el.scrollWidth>el.clientWidth+2)bad.push([el.className||el.tagName,el.scrollWidth-el.clientWidth])
        }
        return bad.slice(0,7)
      })
      if(overflow.length) issues.push([name,width,overflow])
      if (name === 'invoices' && width === 1440) {
        await page.locator('.invoices-page-table tr').filter({hasText:'DM104'}).screenshot({path:out+'/invoice-shortfall.png'})
      }
      if (name === 'reports') {
        const controls = await page.locator('.reports-month-input, .reports-select, .reports-search-control')
          .evaluateAll(elements => elements.map(element => {
            const { top, bottom, height, left } = element.getBoundingClientRect()
            return { top, bottom, height, left }
          }))
        assert.equal(controls.length, 4)
        for (const [index, control] of controls.entries()) {
          const previous = controls[index - 1]
          const sameRow = previous && control.left > previous.left
          if (Math.abs(control.height - controls[0].height) > 0.5 ||
              (sameRow && (Math.abs(control.top - previous.top) > 0.5 ||
                           Math.abs(control.bottom - previous.bottom) > 0.5))) {
            issues.push(['report control alignment', width, controls])
            break
          }
        }
        if (width === 1280 || width === 820) {
          await page.locator('.reports-controls-card').screenshot({path:out+'/filters-'+width+'.png'})
        }
      }
      if([1280,390].includes(width)&&['invoices','dashboard','reports'].includes(name))
        await page.screenshot({path:out+'/'+name+'-'+width+'.png',animations:'disabled'})
    }
    assert.doesNotMatch(await page.locator('.main-content').innerText(),/NaN|undefined|Invalid Date/)
  }
  const visit=async(path,name,selector)=>{
    await page.mouse.move(300,15)
    await page.goto(base+path)
    await page.addStyleTag({content:'*, *::before, *::after { transition:none!important; animation:none!important }'})
    await check(name,selector)
    assert.equal(await page.locator('input[type="date"], input[type="month"]').count(), 0)
  }
  const calendar=page.locator('.calendar-panel:popover-open')
  const calendarButton=name=>calendar.getByRole('button',{name,exact:true})
  const openCalendar=async (control, mode='month')=>{
    await control.click()
    await calendar.waitFor()
    const box=await calendar.boundingBox()
    const {width,height}=page.viewportSize()
    assert.ok(box.x>=0 && box.y>=0 && box.x+box.width<=width && box.y+box.height<=height)
    assert.equal(await calendar.evaluate(el=>el.scrollWidth<=el.clientWidth),true)
    if (mode==='month') {
      assert.match(await control.inputValue(),/^Tháng \d{2}\/\d{4}$/)
      assert.equal(await calendar.locator('.calendar-months button').count(),12)
      assert.ok(await calendarButton('Tháng này').isVisible())
    } else {
      assert.deepEqual(await calendar.locator('.calendar-week span').allTextContents(),['T2','T3','T4','T5','T6','T7','CN'])
      assert.ok(await calendarButton('Hôm nay').isVisible())
    }
  }
  const closeCalendar=async ()=>{
    await calendarButton('Đóng').click()
    await calendar.waitFor({state:'hidden'})
  }
  await visit('/invoices?month=2026-12','invoices','.invoice-payment-status')
  assert.equal(await page.locator('.invoice-list > .invoice-table-scroll + .invoice-list-total').count(),1)
  assert.equal(await page.locator('html').getAttribute('lang'),'vi')
  await page.setViewportSize({width:320,height:640})
  await openCalendar(page.getByLabel('Kỳ hóa đơn'))
  await calendarButton('Năm sau').click()
  await calendarButton('Tháng 1 năm 2027').click()
  assert.equal(await page.getByLabel('Kỳ hóa đơn').inputValue(),'Tháng 01/2027')
  await openCalendar(page.getByLabel('Kỳ hóa đơn'))
  await calendarButton('Năm trước').click()
  await calendarButton('Tháng 12 năm 2026').click()
  await page.setViewportSize({width:1280,height:920})
  const money=async el=>(await el.innerText()).replace(/\s+/g,' ')
  const partial=page.locator('.invoice-payment-status').first()
  assert.equal(await money(partial),'Thiếu 10.000 ₫')
  await page.setViewportSize({width:390,height:850})
  await page.getByRole('button',{name:'Thu thiếu (1)'}).click()
  assert.equal(await money(partial),'Thiếu 10.000 ₫')
  assert.match(await money(page.locator('.invoice-balance')),/10.000 ₫/)
  await page.screenshot({path:out+'/invoices-partial.png',fullPage:true})
  assert.equal(await page.locator('.invoices-page-table tbody tr').count(),1)
  const search=page.getByPlaceholder('Tìm phòng hoặc khách thuê…')
  await search.fill('DM104')
  const request=page.waitForRequest('**/Invoices/images.zip?*')
  const download=page.waitForEvent('download')
  await page.getByRole('button',{name:'Tải ảnh đã lọc'}).click()
  const params=new URL((await request).url()).searchParams
  assert.equal(params.get('search'),'DM104')
  assert.equal(params.get('collection'),'partial')
  assert.equal(params.get('month'),'2026-12-01')
  assert.equal((await download).suggestedFilename(),'AnhHoaDon-2026-12-partial.zip')
  await search.clear()
  await page.getByTitle('Xem chi tiết hóa đơn').click()
  await check('invoice-detail','.modal-body .invoice-payment-status',[320,390,768])
  assert.equal(await money(page.locator('.modal-body .invoice-payment-status')),'Thiếu 10.000 ₫ Đã thu 3.238.000 ₫ Chuyển kỳ 01/2027')
  await page.getByRole('button',{name:'Đóng',exact:true}).click()
  await page.getByRole('button',{name:'Tất cả (8)'}).click()
  await page.getByRole('button',{name:'Thu tiền',exact:true}).first().click()
  await check('collect','.payment-collection-preview',[320,390,768])
  await visit('/','dashboard','.stat-receipts')
  await openCalendar(page.locator('#month-select'))
  await closeCalendar()
  await page.locator('#month-select').press('ArrowDown')
  await calendar.waitFor()
  assert.equal(await calendar.locator('button[aria-pressed="true"]:focus').count(),1)
  await page.keyboard.press('Escape')
  await calendar.waitFor({state:'hidden'})
  assert.match(await money(page.locator('.stat-value').first()),/23.238.000 ₫/)
  assert.match(await money(page.locator('.collection-card')),/20.713.500 ₫/)
  assert.match(await money(page.locator('.unpaid-item').filter({hasText:'DM104'})),/10.000 ₫/)
  await visit('/reports','reports','.ledger-amount')
  const from=page.getByLabel('Từ tháng')
  const to=page.getByLabel('Đến tháng')
  await from.click()
  await page.keyboard.type('06/2026')
  await page.keyboard.press('Enter')
  assert.equal(await from.inputValue(),'Tháng 06/2026')
  await to.fill('12/2026')
  await to.blur()
  await page.setViewportSize({width:1280,height:800})
  await openCalendar(to)
  assert.ok(await calendarButton('Tháng 5 năm 2026').isDisabled())
  assert.ok(await calendarButton('Tháng 6 năm 2026').isEnabled())
  await calendar.screenshot({path:out+'/calendar-month.png'})
  await closeCalendar()
  await openCalendar(from)
  await calendarButton('Năm sau').click()
  await calendarButton('Tháng 1 năm 2027').click()
  await page.locator('.reports-error-alert').waitFor()
  assert.equal(await page.locator('.reports-export-button').isDisabled(),true)
  await from.fill('06/2026')
  await from.blur()
  await page.locator('.ledger-amount').waitFor()
  await visit('/rooms','rooms','.room-card')
  await page.locator('.room-card').first().click()
  await check('room-detail','.contract-field',[320,390,1280])
  assert.match(await money(page.locator('.drawer-content')),/2.200.000 ₫\/tháng/)
  await visit('/contracts','contracts','.contracts-table tbody tr')
  await page.getByRole('button',{name:'Tạo hợp đồng mới'}).click()
  await check('contract-create','.modal-body',[320,390,768])
  await page.setViewportSize({width:320,height:600})
  const start=page.locator('#create-start')
  await start.fill('29/02/2027')
  assert.equal(await start.evaluate(el=>el.validity.valid),false)
  await start.fill('28/02/2028')
  await openCalendar(start,'day')
  await calendarButton('Ngày 29 tháng 2 năm 2028').click()
  assert.equal(await start.inputValue(),'29/02/2028')
  const optional=page.locator('#create-expected')
  await openCalendar(optional,'day')
  await calendarButton('Hôm nay').click()
  assert.match(await optional.inputValue(),/^\d{2}\/\d{2}\/\d{4}$/)
  await openCalendar(optional,'day')
  await calendarButton('Xóa').click()
  assert.equal(await optional.inputValue(),'')
  await page.locator('.btn-close-modal').click()
  await page.setViewportSize({width:1280,height:800})
  await page.getByTitle('Sửa thông tin hợp đồng').first().click()
  await openCalendar(page.locator('#edit-start-date'),'day')
  await calendar.screenshot({path:out+'/calendar-day.png'})
  await calendarButton('Tháng 12 năm 2026').click()
  await calendarButton('Tháng 3 năm 2026').click()
  await calendarButton('Ngày 15 tháng 3 năm 2026').click()
  assert.equal(await page.locator('#edit-start-date').inputValue(),'15/03/2026')
  await openCalendar(page.locator('#edit-end-date'),'day')
  await closeCalendar()
  await page.locator('.btn-close-modal').click()
  await page.getByTitle('Thanh lý & Chốt điện nước').first().click()
  await openCalendar(page.locator('#chk-end-date'),'day')
  await closeCalendar()
  await visit('/tenants','tenants','.tenant-profile-cell')
  await visit('/meter-readings','meters','.meter-toolbar')
  await openCalendar(page.locator('#month-select'))
  await closeCalendar()
  await page.getByRole('button',{name:'Đã ghi (8)'}).click()
  await check('meter-table','.meter-image-cell')
  await visit('/payments','payments','.responsive-table tbody tr')
  const monthInput=page.getByLabel('Tháng ghi sổ')
  await openCalendar(monthInput)
  await closeCalendar()
  await page.getByRole('button',{name:'Ghi chép thu chi'}).click()
  await openCalendar(page.locator('#tx-date'),'day')
  await closeCalendar()
  await page.locator('#tx-name').fill('Kiểm thử lịch')
  await page.locator('#tx-amount').fill('10000')
  await page.locator('#tx-date').click()
  await page.keyboard.type('15/03/2027')
  await page.keyboard.press('Tab')
  await openCalendar(page.locator('#tx-date'),'day')
  await calendarButton('Ngày 16 tháng 3 năm 2027').click()
  const saved=page.waitForRequest(req=>req.url().endsWith('/api/Transactions') && req.method()==='POST')
  await page.getByRole('button',{name:'Lưu giao dịch'}).click()
  const monthly=(await saved).postDataJSON()
  assert.equal(monthly.transactionDate,'2027-03-16')
  assert.equal(monthly.createFixedExpense,false)
  await page.locator('.ledger-modal').waitFor({state:'hidden'})
  assert.equal(await monthInput.inputValue(),'Tháng 03/2027')
  const fixedRow=page.locator('tbody tr').filter({hasText:'Internet'})
  await fixedRow.waitFor()
  assert.match(await money(fixedRow),/Chưa ghi/)
  const saveTransaction=()=>page.waitForRequest(req=>req.url().endsWith('/api/Transactions') && req.method()==='POST')
  await page.getByRole('button',{name:'Ghi chép thu chi'}).click()
  await page.locator('#tx-name').fill('Bản nháp tháng')
  await page.getByRole('tab',{name:'Cố định',exact:true}).click()
  await check('fixed-expense','.ledger-modal',[320,390,768,1280])
  const date=page.locator('#tx-date')
  await openCalendar(date,'day')
  for(const button of ['Tháng trước','Tháng sau']) assert.ok(await calendarButton(button).isDisabled())
  await calendarButton('Tháng 03 năm 2027').click()
  assert.equal(await calendar.locator('.calendar-months button:enabled').count(),1)
  await calendarButton('Tháng 3 năm 2027').click()
  await calendarButton('Ngày 31 tháng 3 năm 2027').click()
  for(const text of ['28/02/2027','01/04/2027']){
    await date.fill(text)
    assert.equal(await date.evaluate(el=>el.validity.valid),false)
  }
  await date.fill('31/03/2027')
  assert.equal(await date.evaluate(el=>el.validity.valid),true)
  await page.locator('#tx-name').fill('Bảo trì')
  await page.locator('#tx-amount').fill('50000')
  await page.getByRole('tab',{name:'Phát sinh theo tháng'}).click()
  assert.equal(await page.locator('#tx-name').inputValue(),'Bản nháp tháng')
  await page.getByRole('tab',{name:'Cố định',exact:true}).click()
  const created=saveTransaction()
  await page.getByRole('button',{name:'Thêm chi phí cố định'}).click()
  const fixed=(await created).postDataJSON()
  assert.equal(fixed.createFixedExpense,true)
  assert.equal(fixed.transactionDate,'2027-03-31')
  assert.equal(fixed.itemName,'Bảo trì')
  await fixedRow.getByTitle('Ghi chi phí tháng này').click()
  await page.locator('#tx-amount').fill('120000')
  const record=saveTransaction()
  await page.getByRole('button',{name:'Lưu giao dịch'}).click()
  assert.equal((await record).postDataJSON().fixedExpenseId,7)
  await fixedRow.getByTitle('Ghi chi phí tháng này').click()
  await page.locator('#tx-name').fill('Mạng Internet')
  const rename=page.waitForRequest(req=>req.url().endsWith('/Transactions/fixed-expenses/7') && req.method()==='PUT')
  await page.getByRole('button',{name:'Lưu tên'}).click()
  assert.equal((await rename).postDataJSON().name,'Mạng Internet')
  await page.getByRole('button',{name:'Ngừng theo dõi'}).click()
  const archive=page.waitForRequest(req=>req.url().endsWith('/Transactions/fixed-expenses/7') && req.method()==='DELETE')
  await page.getByRole('button',{name:'Xác nhận',exact:true}).click()
  await archive
  await page.getByRole('button',{name:/Ngân Hàng SePay/}).click()
  await check('bank','.reconcile-status-badge')
  assert.match(await money(page.locator('.responsive-table')),/−50.000 ₫/)
  assert.ok(await page.getByTitle('Đối soát thủ công').first().isDisabled())
  await page.getByTitle('Đối soát thủ công').last().click()
  await page.locator('#rec-inv').selectOption('1')
  const reconcile=page.waitForRequest('**/Payments/transactions/2/reconcile')
  await page.getByRole('button',{name:'Xác nhận khớp hóa đơn'}).click()
  assert.equal((await reconcile).postDataJSON().invoiceId,1)
  await page.getByRole('button',{name:/Sổ Quỹ Thu Chi/}).click()
  assert.equal(await monthInput.inputValue(),'Tháng 03/2027')
  await visit('/pricing-settings','pricing','.custom-service-row')
  await visit('/support','support','.support-page')
  await visit('/change-password','password','.main-content form')
  invoices[0] = { ...invoices[0], tenantName: 'Nguyễn Hoàng Minh Phương Thảo Ngọc', roomCode:'PENTHOUSE-CANHO-01',
    status:'paid', totalAmount:998765432, paidAmount:101000000, debtAmount:9000000, discountAmount:300000, depositDebtAmount:500000 }
  await page.getByRole('button',{name:'Chuyển chế độ sáng/tối'}).click()
  await visit('/invoices','long-invoice','.invoice-payment-status')
  await openCalendar(page.getByLabel('Kỳ hóa đơn'))
  await closeCalendar()
  await page.getByRole('button',{name:'Chuyển chế độ sáng/tối'}).click()
  user.role='Tenant'
  await visit('/invoices','tenant-invoices','.invoice-payment-status')
  await page.locator('.responsive-table tbody tr button').first().click()
  await check('tenant-detail','.tenant-payment-summary',[320,390,768])
  await visit('/meter-readings','tenant-meter','.responsive-table tbody tr')
  user.role='SuperAdmin'
  await visit('/organizations','organizations','.responsive-table tbody tr')
  await visit('/admins','admins','.responsive-table tbody tr')
  user.role='Admin'
  const mobile=await fixturePage({isMobile:true,hasTouch:true,viewport:{width:360,height:640}})
  await mobile.goto(base+'/invoices?month=2026-12')
  await mobile.locator('.calendar-trigger').tap()
  await mobile.getByRole('button',{name:'Năm sau'}).tap()
  await mobile.getByRole('button',{name:'Tháng 1 năm 2027'}).tap()
  assert.equal(await mobile.getByLabel('Kỳ hóa đơn').inputValue(),'Tháng 01/2027')
  await mobile.goto(base+'/contracts')
  await mobile.getByTitle('Sửa thông tin hợp đồng').first().tap()
  await mobile.locator('#edit-start-date').tap()
  await mobile.getByRole('button',{name:'Ngày 15 tháng 12 năm 2026'}).tap()
  assert.equal(await mobile.locator('#edit-start-date').inputValue(),'15/12/2026')
  await mobile.context().close()
  await page.goto(base+'/login')
  await page.locator('.auth-login-page').waitFor()
  for(const width of widths){
    await page.setViewportSize({width,height:800})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    const box=await page.locator('.auth-login-page form').boundingBox()
    assert.ok(box.x>=0 && box.x+box.width<=width)
  }
} finally {
  console.log('Layout',JSON.stringify(issues))
  console.log('Errors',errors)
  await browser.close()
  await server.close()
}
assert.deepEqual(errors,[])
assert.deepEqual(issues,[])
console.log('Verified layouts, Vietnamese calendar controls and payment summaries.')
