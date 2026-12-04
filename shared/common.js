function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]
  );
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
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : '';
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
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && document.body.dataset.page === 'admin') {
      location.replace('/admin/login');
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
  return (
    String(name || '')
      .trim()
      .split(/\s+/)
      .slice(-2)
      .map((part) => part[0] || '')
      .join('')
      .toUpperCase() || 'HV'
  );
}

function setText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}

function showLocalServerWarning() {
  if (location.protocol !== 'file:') return false;
  const warning = document.createElement('div');
  warning.className = 'local-server-warning';
  warning.setAttribute('role', 'alert');
  warning.textContent =
    'Không mở ứng dụng bằng cách mở trực tiếp file HTML. Hãy chạy npm.cmd start trong thư mục dự án, sau đó truy cập http://127.0.0.1:3000/admin/ để lưu dữ liệu.';
  document.body.prepend(warning);
  return true;
}

function applyTheme(theme) {
  const isLight = theme === 'light';
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    const label = isLight ? 'Chuyển sang chế độ tối' : 'Chuyển sang chế độ sáng';
    const icon = button.querySelector('[data-theme-icon]');
    if (icon) icon.textContent = isLight ? '☾' : '☀';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(isLight));
    button.title = label;
  });
}

function initTheme() {
  const savedTheme = localStorage.getItem('cyberhub-theme');
  applyTheme(savedTheme === 'dark' ? 'dark' : 'light');

  document.querySelectorAll('[data-theme-toggle]').forEach((button) => {
    button.addEventListener('click', () => {
      const nextTheme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      localStorage.setItem('cyberhub-theme', nextTheme);
      applyTheme(nextTheme);
    });
  });
}

initTheme();
