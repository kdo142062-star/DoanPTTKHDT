const statusClass = {
  'Đang sử dụng': 'using',
  'Trống': 'available',
  'Bảo trì': 'maintenance'
};

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function formatMoney(value) {
  return `${Number(value || 0).toLocaleString('vi-VN')} ₫`;
}

function formatDate(value) {
  return new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

function safeImageUrl(value) {
  const text = String(value ?? '').trim();
  if (/^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/i.test(text)) return text;
  try {
    const url = new URL(text);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

async function api(url, options = {}) {
  const isFormData = options.body instanceof FormData;
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && document.body.dataset.page === 'admin') {
      location.replace('/login.html');
    }
    throw new Error(data.error || `Yêu cầu thất bại (${response.status}).`);
  }
  return data;
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove('show'), 3000);
}

function initials(name) {
  return String(name || '').trim().split(/\s+/).slice(-2).map(part => part[0] || '').join('').toUpperCase() || 'HV';
}

function machineTile(machine, interactive = false) {
  const state = statusClass[machine.status] || 'available';
  const stateText = escapeHtml(machine.status || 'Chưa thiết lập');
  const controls = !interactive ? '' : `
    <div class="machine-actions">
      ${machine.sessionId
        ? `<button class="machine-session-button stop-session" data-stop-session="${escapeHtml(machine.sessionId)}">Kết thúc phiên</button>`
        : state === 'available'
          ? `<button class="machine-session-button start-session" data-start-machine="${escapeHtml(machine.id)}">Bắt đầu phiên</button>`
          : ''}
      ${!machine.sessionId ? `<select class="machine-status-select" data-machine-status="${escapeHtml(machine.id)}" aria-label="Đổi trạng thái ${escapeHtml(machine.name)}">
        <option value="">Đổi trạng thái</option>
        <option value="Trống">Trống</option><option value="Bảo trì">Bảo trì</option>
      </select>` : ''}
    </div>`;
  return `<article class="machine-tile ${state}" data-state="${state}" data-name="${escapeHtml(machine.name)}">
    <b>${escapeHtml(machine.name)}</b><small class="machine-type">${stateText}</small>${controls}
  </article>`;
}

function initAdmin() {
  const views = [...document.querySelectorAll('.view')];
  const pageTitle = document.querySelector('#page-title');
  const titles = {
    overview: 'Tổng quan', machines: 'Quản lý máy trạm', members: 'Hội viên',
    menu: 'Menu & giá', orders: 'Đơn hàng F&B', reports: 'Báo cáo trong ngày', settings: 'Cài đặt giá giờ'
  };
  let machines = [];
  let members = [];
  let menuItems = [];
  let filter = 'all';
  const now = new Date();
  setText('current-date', now.toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' }));
  const hour = now.getHours();
  const greeting = hour < 11 ? 'buổi sáng' : hour < 14 ? 'buổi trưa' : hour < 18 ? 'buổi chiều' : 'buổi tối';
  setText('time-greeting', `${greeting}, Admin`);

  function navigate(name) {
    views.forEach(view => view.classList.toggle('active', view.id === `view-${name}`));
    document.querySelectorAll('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.view === name));
    if (pageTitle) pageTitle.textContent = titles[name] || titles.overview;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderMachines() {
    const overview = document.querySelector('#overview-machines');
    const all = document.querySelector('#all-machines');
    if (overview) overview.innerHTML = machines.slice(0, 12).map(machine => machineTile(machine)).join('')
      || '<p class="empty-state">Chưa có máy trạm. Thêm dữ liệu thật bằng nút “Thêm máy trạm”.</p>';
    if (all) {
      all.innerHTML = machines.map(machine => machineTile(machine, true)).join('')
        || '<p class="empty-state">Database chưa có máy trạm.</p>';
      filterMachines();
    }
    const counts = {
      all: machines.length,
      using: machines.filter(machine => machine.status === 'Đang sử dụng').length,
      available: machines.filter(machine => machine.status === 'Trống').length,
      maintenance: machines.filter(machine => machine.status === 'Bảo trì').length
    };
    const ids = { all: 'filter-all-count', using: 'filter-using-count', available: 'filter-available-count', maintenance: 'filter-maintenance-count' };
    Object.entries(ids).forEach(([key, id]) => setText(id, counts[key]));
    setText('nav-machine-count', counts.all);
    setText('machine-using-count', counts.using);
    setText('machine-available-count', counts.available);
    setText('machine-maintenance-count', counts.maintenance);
  }

  function filterMachines() {
    const query = document.querySelector('#machine-search')?.value.trim().toLocaleLowerCase('vi') || '';
    document.querySelectorAll('#all-machines .machine-tile').forEach(tile => {
      tile.hidden = !(filter === 'all' || tile.dataset.state === filter)
        || !tile.dataset.name.toLocaleLowerCase('vi').includes(query);
    });
  }

  async function loadMachines() {
    machines = (await api('/api/machines')).sort((first, second) => {
      const byName = String(first.name || first.id).localeCompare(
        String(second.name || second.id),
        'vi',
        { numeric: true, sensitivity: 'base' }
      );
      return byName || String(first.id).localeCompare(String(second.id), 'vi', { numeric: true, sensitivity: 'base' });
    });
    renderMachines();
  }

  async function checkDatabaseConnection() {
    const indicator = document.querySelector('#database-status');
    if (!indicator) return;
    try {
      const health = await api('/api/health');
      indicator.dataset.state = 'connected';
      indicator.title = `Đã kết nối database ${health.database}.`;
      setText('database-status-text', 'Đang kết nối');
    } catch (error) {
      indicator.dataset.state = 'disconnected';
      indicator.title = error.message;
      setText('database-status-text', 'Mất kết nối');
    }
  }

  async function loadOverview() {
    const data = await api('/api/overview');
    setText('revenue-today', `${Number(data.revenueToday || 0).toLocaleString('vi-VN')} ₫`);
    setText('active-machine-count', data.machinesInUse);
    setText('total-machine-count', data.totalMachines);
    setText('member-count', `${data.totalMembers} hội viên`);
    setText('pending-order-count', data.pendingOrders);
    setText('nav-order-count', data.pendingOrders);
    const occupancy = data.totalMachines ? Math.round(data.machinesInUse / data.totalMachines * 100) : 0;
    setText('machine-occupancy', `${occupancy}%`);
    const bar = document.querySelector('#machine-occupancy-bar');
    if (bar) bar.style.width = `${occupancy}%`;
  }

  async function loadMembers() {
    members = await api('/api/members');
    const tbody = document.querySelector('#members-table');
    if (!tbody) return;
    tbody.innerHTML = members.length ? members.map(member => `
      <tr data-member-search="${escapeHtml(`${member.name} ${member.phone || ''} ${member.id}`.toLocaleLowerCase('vi'))}">
        <td><span class="person-cell"><span class="avatar avatar-blue">${escapeHtml(initials(member.name))}</span><span><b>${escapeHtml(member.name)}</b><small>${escapeHtml(member.email || '—')}</small></span></span></td>
        <td>${escapeHtml(member.id)}</td><td>${escapeHtml(member.phone || '—')}</td>
        <td class="money">${formatMoney(member.balance)}</td>
        <td><span class="badge ${member.status === 'Active' ? 'badge-green' : 'badge-gray'}">${member.status === 'Active' ? 'Hoạt động' : 'Đã khóa'}</span></td>
        <td class="member-actions"><button class="button button-outline member-topup" data-member-id="${escapeHtml(member.id)}">Nạp tiền</button>
        <button class="button button-quiet" data-member-password="${escapeHtml(member.id)}">${member.hasPassword ? 'Đổi mật khẩu' : 'Đặt mật khẩu'}</button></td>
      </tr>`).join('') : '<tr><td colspan="6" class="empty-state">Chưa có hội viên trong database. Thêm hội viên thật để bắt đầu.</td></tr>';
    renderMemberAvatars();
  }

  function renderMemberAvatars() {
    const container = document.querySelector('#member-avatars');
    if (!container) return;
    container.innerHTML = members.slice(0, 4).map((member, index) =>
      `<span class="avatar ${['avatar-blue', 'avatar-purple', 'avatar-cyan'][index % 3]}">${escapeHtml(initials(member.name))}</span>`
    ).join('');
  }

  async function loadMenu() {
    menuItems = await api('/api/menu');
    const tbody = document.querySelector('#menu-table');
    if (!tbody) return;
    tbody.innerHTML = menuItems.length ? menuItems.map(item => `
      <tr><td><span class="menu-name-cell">${safeImageUrl(item.image)
        ? `<img class="menu-thumb" src="${escapeHtml(safeImageUrl(item.image))}" alt="" referrerpolicy="no-referrer">`
        : ''}<b>${escapeHtml(item.name)}</b></span></td><td>${escapeHtml(item.id)}</td>
      <td>${escapeHtml(item.category)}</td><td class="money">${formatMoney(item.price)}</td>
      <td><span class="badge badge-green">Đang bán</span></td></tr>`).join('')
      : '<tr><td colspan="5" class="empty-state">Chưa có món trong database. Thêm menu thật trước khi nhận đơn.</td></tr>';
  }

  async function loadOrders() {
    const orders = await api('/api/orders');
    const grid = document.querySelector('#order-grid');
    if (!grid) return;
    const pending = orders.filter(order => order.status === 'Mới' || order.status === 'Đang chuẩn bị').length;
    setText('orders-status', `${pending} đơn đang chờ`);
    grid.innerHTML = orders.length ? orders.map(order => {
      const next = order.status === 'Mới' ? 'Đang chuẩn bị' : order.status === 'Đang chuẩn bị' ? 'Đã giao' : null;
      const buttonClass = order.status === 'Mới' ? 'button-primary' : 'button-outline';
      return `<article class="order-card">
        <div class="order-card-head"><span class="badge ${order.status === 'Mới' ? 'badge-amber' : 'badge-blue'}">${escapeHtml(order.status)}</span><b>#${escapeHtml(order.id)}</b></div>
        <h3>${escapeHtml(order.machineName || 'Chưa gán máy')}<small>${escapeHtml(order.memberName || 'Khách')}</small></h3>
        <div class="order-line"><span>${escapeHtml(order.items || 'Không có chi tiết món')}</span><b>${formatMoney(order.total)}</b></div>
        <div class="order-total"><span>Tạo lúc</span><b>${escapeHtml(formatDate(order.createdAt))}</b></div>
        ${next ? `<button class="button ${buttonClass} full-width order-action" data-order-id="${escapeHtml(order.id)}" data-next-status="${escapeHtml(next)}">${next === 'Đang chuẩn bị' ? 'Xác nhận đơn' : 'Đánh dấu đã giao'}</button>` : ''}
      </article>`;
    }).join('') : '<p class="empty-state">Chưa có đơn hàng được lưu trong database.</p>';
  }

  async function loadInvoices() {
    const invoices = await api('/api/invoices');
    const tbody = document.querySelector('#invoices-table');
    if (!tbody) return;
    const unpaid = invoices.filter(invoice => invoice.status !== 'Đã thanh toán');
    tbody.innerHTML = unpaid.length ? unpaid.map(invoice => `
    <tr><td>${escapeHtml(invoice.id)}</td>
    <td>${escapeHtml(invoice.memberName || 'Khách')} · ${escapeHtml(invoice.machineName || '—')}</td>
    <td>${formatMoney(invoice.timeCost)}</td><td>${formatMoney(invoice.foodTotal)}</td>
    <td class="money">${formatMoney(invoice.total)}</td><td><span class="badge badge-amber">Chưa thanh toán</span></td>
    <td><button class="button button-outline invoice-pay" data-invoice-id="${escapeHtml(invoice.id)}">Thanh toán</button></td></tr>
    `).join('') : '<tr><td colspan="7" class="empty-state">Không có hóa đơn chờ thanh toán.</td></tr>';
  }

  async function loadActivity() {
    const activities = await api('/api/recent-activity');
    const list = document.querySelector('#recent-activity');
    if (!list) return;
    const icons = { wallet: '₫', order: '▤', maintenance: '⚒' };
    list.innerHTML = activities.length ? activities.map(item => `
      <article class="activity-item"><span class="activity-icon cyan">${icons[item.kind] || '•'}</span>
      <div><b>${escapeHtml(item.title)}</b><p>${escapeHtml(item.detail)}</p><small>${escapeHtml(formatDate(item.createdAt))}</small></div></article>
    `).join('') : '<p class="empty-state">Chưa có hoạt động được ghi nhận.</p>';
  }

  async function loadRates() {
    const rates = await api('/api/rates');
    const tbody = document.querySelector('#rates-table');
    if (!tbody) return;
    tbody.innerHTML = rates.length ? rates.map(rate => `
      <tr><td><b>${escapeHtml(rate.name)}</b></td><td>${escapeHtml(rate.id)}</td>
      <td class="money">${formatMoney(rate.hourlyRate)}</td>
      <td>${escapeHtml(String(rate.startsAt).slice(0, 5))} – ${escapeHtml(String(rate.endsAt).slice(0, 5))}</td></tr>`).join('')
      : '<tr><td colspan="4" class="empty-state">Chưa cấu hình khung giá. Cần thêm giá giờ thật trước khi mở phiên chơi.</td></tr>';
  }

  async function loadReports() {
    const report = await api('/api/reports/daily');
    setText('report-time-revenue', formatMoney(report.timeRevenue));
    setText('report-food-revenue', formatMoney(report.foodRevenue));
    setText('report-topups', formatMoney(report.topUps));
    setText('report-refunds', formatMoney(report.refunds));
    setText('report-session-count', `${report.completedSessions} phiên hoàn thành`);
    const hourly = await api('/api/reports/hourly');
    renderRevenueChart(hourly);
  }

  function renderRevenueChart(rows) {
    const container = document.querySelector('#revenue-chart');
    if (!container) return;
    if (!rows.length) {
      container.innerHTML = '<p class="empty-state">Chưa có hóa đơn đã thanh toán trong ngày.</p>';
      return;
    }
    const values = new Map(rows.map(row => [Number(row.hour), Number(row.revenue)]));
    const maximum = Math.max(...values.values(), 1);
    container.innerHTML = `<div class="bar-chart">${Array.from({ length: 24 }, (_, hour) => {
      const value = values.get(hour) || 0;
      const height = value ? Math.max(4, value / maximum * 100) : 0;
      return `<div class="chart-column" title="${String(hour).padStart(2, '0')}:00 · ${formatMoney(value)}"><i style="height:${height}%"></i><small>${hour % 3 === 0 ? `${String(hour).padStart(2, '0')}:00` : ''}</small></div>`;
    }).join('')}</div>`;
  }

  async function refreshAll() {
    try {
      await Promise.all([loadOverview(), loadMachines(), loadMembers(), loadMenu(), loadOrders(), loadInvoices(), loadActivity(), loadRates(), loadReports()]);
    } catch (error) {
      showToast(`Không tải được dữ liệu: ${error.message}`);
    }
  }

  function openDialog(kind, selectedMember = null) {
    const definitions = {
      machine: {
        eyebrow: 'MÁY TRẠM', title: 'Thêm máy trạm',
        fields: [
          ['name', 'Tên máy', 'text', 'PC-25', true],
          ['type', 'Cấu hình / loại máy', 'text', 'Gaming', true],
          ['ipAddress', 'Địa chỉ IP (không bắt buộc)', 'text', '']
        ],
        endpoint: '/api/machines'
      },
      member: {
        eyebrow: 'HỘI VIÊN', title: 'Thêm hội viên',
        fields: [
          ['name', 'Họ và tên', 'text', '', true],
          ['phone', 'Số điện thoại', 'tel', '', true],
          ['email', 'Email (không bắt buộc)', 'email', ''],
          ['password', 'Mật khẩu hội viên (ít nhất 8 ký tự)', 'password', '', true, 'minlength="8" maxlength="128" autocomplete="new-password"'],
          ['confirmPassword', 'Nhập lại mật khẩu', 'password', '', true, 'minlength="8" maxlength="128" autocomplete="new-password"']
        ],
        endpoint: '/api/members'
      },
      memberPassword: {
        eyebrow: 'HỘI VIÊN',
        title: selectedMember ? `Đặt mật khẩu: ${selectedMember.name}` : 'Đặt mật khẩu hội viên',
        fields: [
          ['password', 'Mật khẩu mới (ít nhất 8 ký tự)', 'password', '', true, 'minlength="8" maxlength="128" autocomplete="new-password"'],
          ['confirmPassword', 'Nhập lại mật khẩu', 'password', '', true, 'minlength="8" maxlength="128" autocomplete="new-password"']
        ],
        endpoint: selectedMember ? `/api/members/${encodeURIComponent(selectedMember.id)}/password` : ''
      },
      menu: {
        eyebrow: 'MENU F&B', title: 'Thêm món mới',
        fields: [
          ['name', 'Tên món', 'text', '', true],
          ['category', 'Nhóm món', 'text', 'Thức uống', true],
          ['price', 'Giá bán (₫)', 'number', '', true, 'min="1" step="1"'],
          ['imageUrl', 'URL ảnh trực tiếp (không dùng link bài viết)', 'url', 'https://example.com/anh-mon.jpg'],
          ['imageFile', 'Hoặc tải ảnh lên (JPG, PNG, WebP; tối đa 5 MB)', 'file', '', false, 'accept="image/jpeg,image/png,image/webp"']
        ],
        endpoint: '/api/menu'
      },
      rate: {
        eyebrow: 'BẢNG GIÁ', title: 'Thêm khung giờ',
        fields: [
          ['name', 'Tên khung giờ', 'text', '', true],
          ['hourlyRate', 'Đơn giá mỗi giờ (₫)', 'number', '', true, 'min="1" step="500"'],
          ['startsAt', 'Giờ bắt đầu', 'time', '00:00', true],
          ['endsAt', 'Giờ kết thúc', 'time', '23:59', true]
        ],
        endpoint: '/api/rates'
      }
    };
    const definition = definitions[kind];
    const dialog = document.querySelector('#action-dialog');
    const form = document.querySelector('#dialog-form');
    setText('dialog-eyebrow', definition.eyebrow);
    setText('dialog-title', definition.title);
    document.querySelector('#dialog-error').textContent = '';
    form.reset();
    form.dataset.endpoint = definition.endpoint;
    form.dataset.kind = kind;
    document.querySelector('#dialog-fields').innerHTML = definition.fields.map(([name, label, type, placeholder, required, extra = '']) => `
      <label class="form-label">${label}<input name="${name}" type="${type}" placeholder="${placeholder}" ${required ? 'required' : ''} ${extra}></label>
    `).join('');
    if (kind === 'menu') {
      document.querySelector('#dialog-fields').insertAdjacentHTML('beforeend', `
        <div class="image-preview" id="image-preview-container" hidden>
          <img id="image-preview" alt="Xem trước ảnh món ăn">
          <span id="image-preview-error" hidden>Link /pin/... là trang Pinterest, không phải tệp ảnh trực tiếp.</span>
        </div>
      `);
      const imageUrl = form.elements.namedItem('imageUrl');
      const imageFile = form.elements.namedItem('imageFile');
      const preview = document.querySelector('#image-preview');
      const previewContainer = document.querySelector('#image-preview-container');
      const previewError = document.querySelector('#image-preview-error');
      let currentPreviewSource = '';
      const updatePreview = () => {
        if (dialogPreviewObjectUrl) URL.revokeObjectURL(dialogPreviewObjectUrl);
        dialogPreviewObjectUrl = null;
        const file = imageFile.files[0];
        const src = file
          ? (dialogPreviewObjectUrl = URL.createObjectURL(file))
          : safeImageUrl(imageUrl.value);
        currentPreviewSource = src;
        form.dataset.imageUrlPreviewState = src ? 'loading' : 'empty';
        previewError.hidden = true;
        preview.hidden = !src;
        previewContainer.hidden = !src;
        if (src) preview.src = src;
        else preview.removeAttribute('src');
      };
      imageUrl.addEventListener('input', () => {
        if (imageUrl.value.trim()) imageFile.value = '';
        updatePreview();
      });
      imageFile.addEventListener('change', () => {
        if (imageFile.files.length) imageUrl.value = '';
        updatePreview();
      });
      preview.addEventListener('load', () => {
        if (!imageFile.files.length && currentPreviewSource === safeImageUrl(imageUrl.value) && currentPreviewSource) {
          form.dataset.imageUrlPreviewState = 'loaded';
        }
      });
      preview.addEventListener('error', () => {
        if (!imageFile.files.length && currentPreviewSource === safeImageUrl(imageUrl.value)) {
          form.dataset.imageUrlPreviewState = 'failed';
        }
        previewError.textContent = imageFile.files.length
          ? 'Tệp ảnh không thể xem trước; hãy chọn ảnh JPG, PNG hoặc WebP.'
          : 'Link /pin/... là trang Pinterest, không phải tệp ảnh trực tiếp.';
        preview.hidden = true;
        previewError.hidden = false;
      });
    }
    dialog.showModal();
  }

  const dialog = document.querySelector('#action-dialog');
  const dialogForm = document.querySelector('#dialog-form');
  let dialogPreviewObjectUrl = null;
  dialog.addEventListener('close', () => {
    if (dialogPreviewObjectUrl) URL.revokeObjectURL(dialogPreviewObjectUrl);
    dialogPreviewObjectUrl = null;
  });
  dialogForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = dialogForm.querySelector('[type="submit"]');
    const errorElement = document.querySelector('#dialog-error');
    submit.disabled = true;
    errorElement.textContent = '';
    const formData = new FormData(dialogForm);
    const payload = Object.fromEntries([...formData.entries()].filter(([, value]) => typeof value === 'string'));
    if (payload.price) payload.price = Number(payload.price);
    if (payload.hourlyRate) payload.hourlyRate = Number(payload.hourlyRate);
    try {
      const imageUrl = dialogForm.elements.namedItem('imageUrl');
      if (dialogForm.dataset.kind === 'menu' && imageUrl.value.trim()) {
        const previewState = dialogForm.dataset.imageUrlPreviewState;
        if (previewState === 'loading') {
          throw new Error('Ảnh đang tải xem trước. Đợi ảnh hiển thị rồi bấm Lưu.');
        }
        if (previewState !== 'loaded') {
          throw new Error('URL cần trỏ thẳng đến tệp ảnh. Link bài Pinterest dạng /pin/... không phải URL ảnh; hãy dùng link ảnh trực tiếp hoặc tải ảnh lên.');
        }
      }
      const imageFile = formData.get('imageFile');
      const body = dialogForm.dataset.kind === 'menu' && imageFile instanceof File && imageFile.size
        ? formData
        : JSON.stringify(payload);
      await api(dialogForm.dataset.endpoint, { method: 'POST', body });
      dialog.close();
      await refreshAll();
      showToast(dialogForm.dataset.kind === 'memberPassword'
        ? 'Đã cập nhật mật khẩu hội viên.'
        : dialogForm.dataset.kind === 'member'
          ? 'Đã tạo hội viên và đặt mật khẩu.'
          : 'Đã lưu dữ liệu vào SQL Server.');
    } catch (error) {
      errorElement.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());
  document.querySelector('#cancel-dialog').addEventListener('click', () => dialog.close());
  document.querySelector('#add-machine').addEventListener('click', () => openDialog('machine'));
  document.querySelector('#add-member').addEventListener('click', () => openDialog('member'));
  document.querySelector('#add-menu-item').addEventListener('click', () => openDialog('menu'));
  document.querySelector('#add-rate').addEventListener('click', () => openDialog('rate'));

  document.querySelectorAll('.nav-link[data-view]').forEach(link => link.addEventListener('click', () => navigate(link.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(link => link.addEventListener('click', () => navigate(link.dataset.go)));
  document.querySelector('#refresh-button').addEventListener('click', refreshAll);
  document.querySelector('#refresh-members').addEventListener('click', () => loadMembers().catch(error => showToast(error.message)));
  document.querySelector('#refresh-reports').addEventListener('click', () => loadReports().catch(error => showToast(error.message)));
  document.querySelector('#admin-logout').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST' });
      location.replace('/login.html');
    } catch (error) {
      showToast(error.message);
    }
  });
  document.querySelector('#machine-search').addEventListener('input', filterMachines);
  document.querySelectorAll('.filter-tab').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('.filter-tab').forEach(item => item.classList.toggle('active', item === tab));
    filter = tab.dataset.filter;
    filterMachines();
  }));
  document.querySelector('#member-search').addEventListener('input', event => {
    const query = event.target.value.trim().toLocaleLowerCase('vi');
    document.querySelectorAll('#members-table tr[data-member-search]').forEach(row => {
      row.hidden = !row.dataset.memberSearch.includes(query);
    });
  });
  document.querySelector('#members-table').addEventListener('click', async event => {
    const passwordButton = event.target.closest('[data-member-password]');
    if (passwordButton) {
      const member = members.find(item => item.id === passwordButton.dataset.memberPassword);
      if (member) openDialog('memberPassword', member);
      return;
    }
    const button = event.target.closest('[data-member-id]');
    if (!button) return;
    const amount = Number(window.prompt('Nhập số tiền nạp (VNĐ):'));
    if (!Number.isFinite(amount) || amount <= 0) return;
    const method = window.prompt('Phương thức nạp: Tiền mặt hoặc QR', 'Tiền mặt');
    if (!method) return;
    button.disabled = true;
    try {
      const topup = await api(`/api/members/${encodeURIComponent(button.dataset.memberId)}/topups`, {
        method: 'POST', body: JSON.stringify({ amount, method: method.trim() })
      });
      await Promise.all([loadMembers(), loadActivity(), loadOverview(), loadReports()]);
      showToast(`Đã nạp ${formatMoney(topup.amount)}. Số dư mới: ${formatMoney(topup.balance)}.`);
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });

  document.querySelector('#all-machines').addEventListener('change', async event => {
    const select = event.target.closest('[data-machine-status]');
    if (!select || !select.value) return;
    try {
      await api(`/api/machines/${encodeURIComponent(select.dataset.machineStatus)}/status`, {
        method: 'PATCH', body: JSON.stringify({ status: select.value })
      });
      await Promise.all([loadMachines(), loadOverview()]);
      showToast('Trạng thái máy đã được cập nhật.');
    } catch (error) {
      showToast(error.message);
      await loadMachines();
    }
  });
  document.querySelector('#all-machines').addEventListener('click', async event => {
    const startButton = event.target.closest('[data-start-machine]');
    const stopButton = event.target.closest('[data-stop-session]');
    try {
      if (startButton) {
        const memberId = window.prompt('Nhập mã hội viên để bắt đầu phiên:');
        if (!memberId) return;
        await api('/api/sessions', {
          method: 'POST',
          body: JSON.stringify({ memberId: memberId.trim(), machineId: startButton.dataset.startMachine })
        });
        showToast('Đã bắt đầu phiên chơi và cập nhật trạng thái máy.');
      } else if (stopButton) {
        const invoice = await api(`/api/sessions/${encodeURIComponent(stopButton.dataset.stopSession)}/stop`, { method: 'POST' });
        showToast(`Đã kết thúc phiên. Hóa đơn ${invoice.id}: ${formatMoney(invoice.total)}.`);
      } else {
        return;
      }
      await refreshAll();
    } catch (error) {
      showToast(error.message);
    }
  });
  document.querySelector('#order-grid').addEventListener('click', async event => {
    const button = event.target.closest('[data-order-id]');
    if (!button) return;
    button.disabled = true;
    try {
      await api(`/api/orders/${encodeURIComponent(button.dataset.orderId)}/status`, {
        method: 'PATCH', body: JSON.stringify({ status: button.dataset.nextStatus })
      });
      await Promise.all([loadOrders(), loadInvoices(), loadOverview(), loadActivity()]);
      showToast('Trạng thái đơn hàng đã được lưu.');
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });
  document.querySelector('#invoices-table').addEventListener('click', async event => {
    const button = event.target.closest('[data-invoice-id]');
    if (!button) return;
    const method = window.prompt('Phương thức thanh toán: Tiền mặt, QR hoặc Tài khoản', 'Tiền mặt');
    if (!method) return;
    button.disabled = true;
    try {
      await api(`/api/invoices/${encodeURIComponent(button.dataset.invoiceId)}/pay`, {
        method: 'POST', body: JSON.stringify({ method: method.trim() })
      });
      await Promise.all([loadInvoices(), loadOverview(), loadReports(), loadActivity()]);
      showToast('Thanh toán đã được ghi nhận trong SQL Server.');
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
    }
  });

  refreshAll();
  checkDatabaseConnection();
  setInterval(checkDatabaseConnection, 15000);
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function initAdminLogin() {
  const form = document.querySelector('#admin-login-form');
  const errorElement = document.querySelector('#admin-login-error');
  const submit = form.querySelector('[type="submit"]');

  api('/api/admin/session').then(sessionState => {
    if (sessionState.authenticated) location.replace('/admin.html');
  }).catch(error => {
    errorElement.textContent = error.message;
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    errorElement.textContent = '';
    submit.disabled = true;
    const credentials = Object.fromEntries(new FormData(form).entries());
    try {
      await api('/api/admin/login', { method: 'POST', body: JSON.stringify(credentials) });
      location.replace('/admin.html');
    } catch (error) {
      errorElement.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
}

function initUser() {
  let memberData = null;
  let menuItems = [];
  const cart = new Map();
  const loginForm = document.querySelector('#member-login');
  const accessPanel = document.querySelector('#member-access');
  const content = document.querySelector('#home');
  const cartCount = document.querySelector('#cart-count');
  const cartTotal = document.querySelector('#cart-total');
  const orderButton = document.querySelector('#place-order');
  let sessionTimer;
  accessPanel.hidden = true;

  function renderCart() {
    const count = [...cart.values()].reduce((sum, quantity) => sum + quantity, 0);
    const total = [...cart.entries()].reduce((sum, [id, quantity]) => {
      const item = menuItems.find(menuItem => menuItem.id === id);
      return sum + (item ? Number(item.price) * quantity : 0);
    }, 0);
    cartCount.textContent = `${count} món`;
    cartTotal.textContent = formatMoney(total);
    orderButton.disabled = count === 0 || !memberData?.session;
  }

  function renderMenu() {
    const container = document.querySelector('#menu-items');
    const state = document.querySelector('#menu-state');
    state.textContent = menuItems.length ? `${menuItems.length} món đang bán` : 'Chưa có món trong menu';
    container.innerHTML = menuItems.length ? menuItems.map(item => {
      const image = safeImageUrl(item.image);
      const art = image
        ? `<img src="${escapeHtml(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : item.category.toLocaleLowerCase('vi').includes('uống') ? '☕' : '🍽';
      return `
        <article class="menu-item"><span class="food-art">${art}</span>
        <span class="menu-item-info"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.category)}</small>
        <span class="menu-item-price">${formatMoney(item.price)}</span></span>
        <button class="add-food" data-food-id="${escapeHtml(item.id)}" aria-label="Thêm ${escapeHtml(item.name)}">+</button></article>
      `;
    }).join('') : '<p class="empty-state">Chưa có món đang bán. Quản trị viên cần nhập menu thật.</p>';
    renderCart();
  }

  function renderSession(session) {
    const status = document.querySelector('#session-status');
    const machine = document.querySelector('#session-machine');
    const started = document.querySelector('#session-start');
    const time = document.querySelector('#session-time');
    const cost = document.querySelector('#session-cost');
    clearInterval(sessionTimer);
    if (!session) {
      status.className = 'badge badge-gray';
      status.textContent = 'CHƯA CÓ PHIÊN';
      machine.textContent = 'Chưa có phiên sử dụng';
      started.textContent = '—';
      time.textContent = '—';
      cost.textContent = '—';
      document.querySelector('#order-hint').textContent = 'Chưa có phiên chơi đang hoạt động. Nhờ nhân viên mở máy trước khi đặt món.';
      return;
    }
    status.className = 'badge badge-green';
    status.textContent = 'ĐANG SỬ DỤNG';
    machine.textContent = session.machineName;
    started.textContent = new Date(session.startedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    document.querySelector('#order-hint').textContent = 'Đơn hàng sẽ được lưu và tính vào hóa đơn phiên chơi.';
    const startedAt = new Date(session.startedAt).getTime();
    const hourlyRate = Number(session.hourlyRate || 0);
    function updateClock() {
      const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor(seconds % 3600 / 60);
      const remainder = seconds % 60;
      time.textContent = [hours, minutes, remainder].map(value => String(value).padStart(2, '0')).join(':');
      const roundedMinutes = Math.ceil(seconds / 60);
      cost.textContent = formatMoney(Math.round(roundedMinutes * hourlyRate / 60));
    }
    updateClock();
    sessionTimer = setInterval(updateClock, 1000);
  }

  function renderHistory(transactions) {
    const list = document.querySelector('#history-list');
    list.innerHTML = transactions.length ? transactions.map(item => `
      <div class="history-row"><span class="history-icon ${Number(item.amount) >= 0 ? 'add' : 'spend'}">${Number(item.amount) >= 0 ? '₫' : '−'}</span>
      <span><b>${escapeHtml(item.type)}</b><small>${escapeHtml(item.note || item.method || '')} · ${escapeHtml(formatDate(item.createdAt))}</small></span>
      <strong class="${Number(item.amount) >= 0 ? 'add-amount' : ''}">${formatMoney(item.amount)}</strong>
      <span class="badge badge-green">Đã ghi nhận</span></div>
    `).join('') : '<p class="empty-state">Chưa có giao dịch trong database.</p>';
  }

  function showMember(data) {
    memberData = data;
    const member = data.member;
    loginForm.reset();
    accessPanel.hidden = true;
    content.hidden = false;
    setText('user-name', member.name);
    setText('user-member-id', member.id);
    setText('user-avatar', initials(member.name));
    setText('welcome-name', member.name);
    setText('wallet-balance', `${Number(member.balance).toLocaleString('vi-VN')} ₫`);
    setText('wallet-member-id', member.id);
    renderSession(data.session);
    renderHistory(data.transactions);
    document.querySelector('#member-logout').hidden = false;
    renderCart();
  }

  loginForm.addEventListener('submit', async event => {
    event.preventDefault();
    const errorElement = document.querySelector('#login-error');
    const submit = loginForm.querySelector('[type="submit"]');
    submit.disabled = true;
    errorElement.textContent = '';
    const values = Object.fromEntries(new FormData(loginForm).entries());
    try {
      const data = await api('/api/member-login', { method: 'POST', body: JSON.stringify(values) });
      const menuResponse = await api('/api/menu');
      menuItems = menuResponse;
      renderMenu();
      showMember(data);
    } catch (error) {
      errorElement.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });

  const logoutButton = document.querySelector('#member-logout');
  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    try {
      await api('/api/member-logout', { method: 'POST' });
      clearInterval(sessionTimer);
      memberData = null;
      cart.clear();
      loginForm.reset();
      accessPanel.hidden = false;
      content.hidden = true;
      logoutButton.hidden = true;
      setText('user-name', 'Chưa đăng nhập');
      setText('user-member-id', 'Khu vực hội viên');
      setText('user-avatar', 'HV');
      renderCart();
    } catch (error) {
      showToast(`Không thể đăng xuất: ${error.message}`);
    } finally {
      logoutButton.disabled = false;
    }
  });

  document.querySelector('#menu-items').addEventListener('click', event => {
    const button = event.target.closest('[data-food-id]');
    if (!button) return;
    const item = menuItems.find(menuItem => menuItem.id === button.dataset.foodId);
    if (!item) return;
    cart.set(item.id, (cart.get(item.id) || 0) + 1);
    renderCart();
    showToast(`Đã thêm ${item.name} vào giỏ.`);
  });

  orderButton.addEventListener('click', async () => {
    if (!memberData?.session) return;
    orderButton.disabled = true;
    try {
      const items = [...cart.entries()].map(([id, quantity]) => ({ id, quantity }));
      const order = await api('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ machineId: memberData.session.machineId, items })
      });
      cart.clear();
      renderCart();
      showToast(`Đã lưu đơn ${order.id} vào database.`);
    } catch (error) {
      showToast(error.message);
      renderCart();
    }
  });

  async function restoreMemberSession() {
    const errorElement = document.querySelector('#login-error');
    try {
      const state = await api('/api/member-session');
      if (!state.authenticated) {
        accessPanel.hidden = false;
        return;
      }

      showMember(state);
      try {
        menuItems = await api('/api/menu');
        renderMenu();
      } catch (error) {
        document.querySelector('#menu-state').textContent = 'Không thể tải menu';
        showToast(error.message);
      }
    } catch (error) {
      accessPanel.hidden = false;
      errorElement.textContent = error.message;
    }
  }

  renderCart();
  restoreMemberSession();
}

function showLocalServerWarning() {
  if (location.protocol !== 'file:') return false;
  const warning = document.createElement('div');
  warning.className = 'local-server-warning';
  warning.setAttribute('role', 'alert');
  warning.textContent = 'Không mở ứng dụng bằng cách mở trực tiếp file HTML. Hãy chạy npm.cmd start trong thư mục dự án, sau đó truy cập http://127.0.0.1:3000/admin.html để lưu dữ liệu.';
  document.body.prepend(warning);
  return true;
}

if (!showLocalServerWarning()) {
  if (document.body.dataset.page === 'admin') initAdmin();
  if (document.body.dataset.page === 'admin-login') initAdminLogin();
  if (document.body.dataset.page === 'user') initUser();
}
