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
      const item = menuItems.find((menuItem) => menuItem.id === id);
      return sum + (item ? Number(item.price) * quantity : 0);
    }, 0);
    cartCount.textContent = `${count} món`;
    cartTotal.textContent = formatMoney(total);
    orderButton.disabled = count === 0 || !memberData?.session;
  }

  function renderMenu() {
    const container = document.querySelector('#menu-items');
    const state = document.querySelector('#menu-state');
    state.textContent = menuItems.length
      ? `${menuItems.length} món đang bán`
      : 'Chưa có món trong menu';
    container.innerHTML = menuItems.length
      ? menuItems
          .map((item) => {
            const image = safeImageUrl(item.image);
            const art = image
              ? `<img src="${escapeHtml(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
              : item.category.toLocaleLowerCase('vi').includes('uống')
                ? '☕'
                : '🍽';
            return `
        <article class="menu-item"><span class="food-art">${art}</span>
        <span class="menu-item-info"><b>${escapeHtml(item.name)}</b><small>${escapeHtml(item.category)}</small>
        <span class="menu-item-price">${formatMoney(item.price)}</span></span>
        <button class="add-food" data-food-id="${escapeHtml(item.id)}" aria-label="Thêm ${escapeHtml(item.name)}">+</button></article>
      `;
          })
          .join('')
      : '<p class="empty-state">Chưa có món đang bán. Quản trị viên cần nhập menu thật.</p>';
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
      document.querySelector('#order-hint').textContent =
        'Chưa có phiên chơi đang hoạt động. Nhờ nhân viên mở máy trước khi đặt món.';
      return;
    }
    status.className = 'badge badge-green';
    status.textContent = 'ĐANG SỬ DỤNG';
    machine.textContent = session.machineName;
    started.textContent = new Date(session.startedAt).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    document.querySelector('#order-hint').textContent =
      'Đơn hàng sẽ được lưu và tính vào hóa đơn phiên chơi.';
    const startedAt = new Date(session.startedAt).getTime();
    const hourlyRate = Number(session.hourlyRate || 0);
    function updateClock() {
      const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      const remainder = seconds % 60;
      time.textContent = [hours, minutes, remainder]
        .map((value) => String(value).padStart(2, '0'))
        .join(':');
      const roundedMinutes = Math.ceil(seconds / 60);
      cost.textContent = formatMoney(Math.round((roundedMinutes * hourlyRate) / 60));
    }
    updateClock();
    sessionTimer = setInterval(updateClock, 1000);
  }

  function renderHistory(transactions) {
    const list = document.querySelector('#history-list');
    list.innerHTML = transactions.length
      ? transactions
          .map(
            (item) => `
      <div class="history-row"><span class="history-icon ${Number(item.amount) >= 0 ? 'add' : 'spend'}">${Number(item.amount) >= 0 ? '₫' : '−'}</span>
      <span><b>${escapeHtml(item.type)}</b><small>${escapeHtml(item.note || item.method || '')} · ${escapeHtml(formatDate(item.createdAt))}</small></span>
      <strong class="${Number(item.amount) >= 0 ? 'add-amount' : ''}">${formatMoney(item.amount)}</strong>
      <span class="badge badge-green">Đã ghi nhận</span></div>
    `
          )
          .join('')
      : '<p class="empty-state">Chưa có giao dịch trong database.</p>';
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

  loginForm.addEventListener('submit', async (event) => {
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

  document.querySelector('#menu-items').addEventListener('click', (event) => {
    const button = event.target.closest('[data-food-id]');
    if (!button) return;
    const item = menuItems.find((menuItem) => menuItem.id === button.dataset.foodId);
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
        body: JSON.stringify({ machineId: memberData.session.machineId, items }),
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

if (!showLocalServerWarning() && document.body.dataset.page === 'user') initUser();
