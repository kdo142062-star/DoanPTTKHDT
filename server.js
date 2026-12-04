const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const sql = require('mssql/msnodesqlv8');

const app = express();
const host = process.env.APP_HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const database = process.env.DB_NAME || 'CyberHubCafe';
const adminCredentials = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'admin-auth.local.json'), 'utf8')
);
const adminPasswordSalt = Buffer.from(adminCredentials.salt || '', 'hex');
const adminPasswordHash = Buffer.from(adminCredentials.passwordHash || '', 'hex');
if (
  !adminCredentials.username ||
  adminPasswordSalt.length !== 16 ||
  adminPasswordHash.length !== 64
) {
  throw new Error(
    'admin-auth.local.json must contain a username, a 16-byte salt, and a 64-byte password hash.'
  );
}
const uploadDirectory = path.join(__dirname, 'uploads');
const imageExtensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};
fs.mkdirSync(uploadDirectory, { recursive: true });

const imageUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => {
      callback(
        null,
        `${crypto.randomBytes(16).toString('hex')}${imageExtensions[file.mimetype] || ''}`
      );
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!imageExtensions[file.mimetype]) {
      callback(httpError(400, 'Chỉ chấp nhận ảnh JPG, PNG hoặc WebP.'));
      return;
    }
    callback(null, true);
  },
});
const poolPromise = new sql.ConnectionPool({
  server: process.env.DB_SERVER || 'localhost\\MSSQL2022',
  database,
  driver: process.env.DB_DRIVER || 'ODBC Driver 17 for SQL Server',
  options: {
    trustedConnection: true,
    trustServerCertificate: true,
  },
  pool: {
    max: 8,
    min: 0,
    idleTimeoutMillis: 30000,
  },
  connectionTimeout: 10000,
  requestTimeout: 15000,
}).connect();

app.use(express.json({ limit: '32kb' }));
app.use(
  session({
    name: 'cyberhub.admin.sid',
    secret: process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'strict',
      secure: false,
      maxAge: 8 * 60 * 60 * 1000,
    },
  })
);
app.use(
  '/uploads',
  express.static(uploadDirectory, {
    dotfiles: 'deny',
    index: false,
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
  })
);

app.get('/', (req, res) => res.redirect('/admin/'));
app.get('/admin/', requireAdminPage, (req, res) =>
  res.sendFile(path.join(__dirname, 'admin', 'index.html'))
);
app.get('/admin/login', (req, res) => {
  if (req.session.adminUsername) return res.redirect('/admin/');
  res.sendFile(path.join(__dirname, 'admin', 'login.html'));
});
app.get('/user/', (req, res) => res.sendFile(path.join(__dirname, 'user', 'index.html')));

app.get('/admin.html', (req, res) => res.redirect('/admin/'));
app.get('/login.html', (req, res) => res.redirect('/admin/login'));
app.get('/user.html', (req, res) => res.redirect('/user/'));

for (const [url, file] of Object.entries({
  '/admin/app.js': path.join(__dirname, 'admin', 'app.js'),
  '/user/app.js': path.join(__dirname, 'user', 'app.js'),
  '/shared/common.js': path.join(__dirname, 'shared', 'common.js'),
  '/shared/styles.css': path.join(__dirname, 'shared', 'styles.css'),
})) {
  app.get(url, (req, res) => res.sendFile(file));
}

app.get('/api/admin/session', (req, res) => {
  res.json({ authenticated: Boolean(req.session.adminUsername) });
});

app.post('/api/admin/login', async (req, res) => {
  const username = req.body?.username;
  const password = req.body?.password;
  if (typeof username !== 'string' || typeof password !== 'string' || password.length > 256) {
    throw httpError(400, 'Vui lòng nhập tên đăng nhập và mật khẩu.');
  }
  const usernameBuffer = Buffer.from(username);
  const expectedUsernameBuffer = Buffer.from(adminCredentials.username);
  const usernameMatches =
    usernameBuffer.length === expectedUsernameBuffer.length &&
    crypto.timingSafeEqual(usernameBuffer, expectedUsernameBuffer);
  const submittedHash = await new Promise((resolve, reject) => {
    crypto.scrypt(password, adminPasswordSalt, adminPasswordHash.length, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
  if (!usernameMatches || !crypto.timingSafeEqual(submittedHash, adminPasswordHash)) {
    throw httpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  req.session.adminUsername = adminCredentials.username;
  res.json({ authenticated: true });
});

app.use('/api', (req, res, next) => {
  const isPublicApi =
    (req.method === 'GET' &&
      ['/health', '/admin/session', '/member-session', '/menu'].includes(req.path)) ||
    (req.method === 'POST' &&
      ['/admin/login', '/member-login', '/member-logout'].includes(req.path));
  const isMemberOrder = req.method === 'POST' && req.path === '/orders' && req.session.memberId;
  if (isPublicApi || req.session.adminUsername || isMemberOrder) return next();
  const message =
    req.path === '/orders'
      ? 'Vui lòng đăng nhập tài khoản hội viên.'
      : 'Vui lòng đăng nhập tài khoản quản trị.';
  res.status(401).json({ error: message });
});

app.post('/api/admin/logout', (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error);
    res.clearCookie('cyberhub.admin.sid', { httpOnly: true, sameSite: 'strict', secure: false });
    res.json({ authenticated: false });
  });
});

app.get('/api/health', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query('SELECT DB_NAME() AS databaseName');
  res.json({ status: 'ok', database: result.recordset[0].databaseName });
});

app.get('/api/overview', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT
      (SELECT COUNT(*) FROM dbo.MayTram) AS totalMachines,
      (SELECT COUNT(*) FROM dbo.MayTram WHERE trangThai = N'Đang sử dụng') AS machinesInUse,
      (SELECT COUNT(*) FROM dbo.MayTram WHERE trangThai = N'Trống') AS machinesAvailable,
      (SELECT COUNT(*) FROM dbo.MayTram WHERE trangThai = N'Bảo trì') AS machinesMaintenance,
      (SELECT COUNT(*) FROM dbo.HoiVien WHERE trangThai = 'Active') AS totalMembers,
      (SELECT COUNT(*) FROM dbo.DonHangFB WHERE trangThai IN (N'Mới', N'Đang chuẩn bị')) AS pendingOrders,
      (SELECT COALESCE(SUM(tongThanhToan), 0) FROM dbo.HoaDon
       WHERE ngayLap >= CONVERT(date, GETDATE()) AND trangThai = N'Đã thanh toán') AS revenueToday
  `);
  res.json(result.recordset[0]);
});

app.get('/api/recent-activity', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT TOP (8) title, detail, createdAt, kind
    FROM (
      SELECT N'Giao dịch hội viên' AS title,
             CONCAT(h.hoTen, N' · ', g.loaiGD) AS detail,
             g.thoiGian AS createdAt, 'wallet' AS kind
      FROM dbo.LichSuGiaoDich g
      LEFT JOIN dbo.HoiVien h ON h.maHV = g.maHV
      UNION ALL
      SELECT N'Đơn hàng F&B' AS title,
             CONCAT(COALESCE(m.tenMay, N'Chưa gán máy'), N' · ', d.trangThai) AS detail,
             d.ngayTao AS createdAt, 'order' AS kind
      FROM dbo.DonHangFB d
      LEFT JOIN dbo.PhienSuDung p ON p.maPhien = d.maPhien
      LEFT JOIN dbo.MayTram m ON m.maMay = p.maMay
      UNION ALL
      SELECT N'Báo hỏng máy' AS title,
             CONCAT(m.tenMay, N' · ', b.trangThai) AS detail,
             b.thoiGianBao AS createdAt, 'maintenance' AS kind
      FROM dbo.PhieuBaoHong b
      INNER JOIN dbo.MayTram m ON m.maMay = b.maMay
    ) activity
    ORDER BY createdAt DESC
  `);
  res.json(result.recordset);
});

app.get('/api/reports/daily', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT
      (SELECT COALESCE(SUM(tienGio), 0) FROM dbo.HoaDon
       WHERE ngayLap >= CONVERT(date, GETDATE()) AND trangThai = N'Đã thanh toán') AS timeRevenue,
      (SELECT COALESCE(SUM(tienFB), 0) FROM dbo.HoaDon
       WHERE ngayLap >= CONVERT(date, GETDATE()) AND trangThai = N'Đã thanh toán') AS foodRevenue,
      (SELECT COUNT(*) FROM dbo.PhienSuDung
       WHERE thoiGianBatDau >= CONVERT(date, GETDATE()) AND thoiGianKetThuc IS NOT NULL) AS completedSessions,
      (SELECT COALESCE(SUM(soTien), 0) FROM dbo.LichSuGiaoDich
       WHERE thoiGian >= CONVERT(date, GETDATE()) AND loaiGD = N'Nạp tiền') AS topUps,
      (SELECT COALESCE(SUM(soTien), 0) FROM dbo.LichSuGiaoDich
       WHERE thoiGian >= CONVERT(date, GETDATE()) AND loaiGD = N'Hoàn tiền') AS refunds
  `);
  res.json(result.recordset[0]);
});

app.get('/api/reports/hourly', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT DATEPART(hour, ngayLap) AS hour,
           SUM(tongThanhToan) AS revenue
    FROM dbo.HoaDon
    WHERE ngayLap >= CONVERT(date, GETDATE()) AND trangThai = N'Đã thanh toán'
    GROUP BY DATEPART(hour, ngayLap)
    ORDER BY hour
  `);
  res.json(result.recordset);
});

app.get('/api/machines', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT m.maMay AS id, m.tenMay AS name, m.loaiMay AS type, m.ipAddress,
           m.trangThai AS status, s.maPhien AS sessionId, s.maHV AS memberId
    FROM dbo.MayTram m
    OUTER APPLY (
      SELECT TOP (1) p.maPhien, p.maHV
      FROM dbo.PhienSuDung p
      WHERE p.maMay = m.maMay AND p.thoiGianKetThuc IS NULL
      ORDER BY p.thoiGianBatDau DESC
    ) s
    ORDER BY m.maMay
  `);
  res.json(result.recordset);
});

app.post('/api/machines', async (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, 80);
  const type = cleanText(body.type, 60);
  const ipAddress = cleanText(body.ipAddress, 45, true);
  if (!name || !type) throw httpError(400, 'Vui lòng nhập tên máy và cấu hình máy.');
  if (body.ipAddress && !ipAddress) throw httpError(400, 'Địa chỉ IP không hợp lệ.');

  const pool = await poolPromise;
  const id = `PC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .input('name', sql.NVarChar(80), name)
    .input('type', sql.NVarChar(60), type)
    .input('ipAddress', sql.VarChar(45), ipAddress)
    .input('status', sql.NVarChar(30), 'Trống').query(`
      INSERT dbo.MayTram (maMay, tenMay, loaiMay, ipAddress, trangThai)
      VALUES (@id, @name, @type, @ipAddress, @status)
    `);
  res.status(201).json({ id, name, type, ipAddress, status: 'Trống' });
});

app.patch('/api/machines/:id/status', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const status = cleanText(req.body?.status, 30);
  const allowedStatuses = ['Trống', 'Bảo trì'];
  if (!allowedStatuses.includes(status)) throw httpError(400, 'Trạng thái máy không hợp lệ.');

  const pool = await poolPromise;
  const result = await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .input('status', sql.NVarChar(30), status).query(`
      UPDATE dbo.MayTram
      SET trangThai = @status
      WHERE maMay = @id
        AND NOT EXISTS (SELECT 1 FROM dbo.PhienSuDung WHERE maMay = @id AND thoiGianKetThuc IS NULL);
      SELECT @@ROWCOUNT AS affectedRows;
    `);
  if (!result.recordset[0].affectedRows) {
    const exists = await pool
      .request()
      .input('id', sql.VarChar(20), id)
      .query('SELECT 1 AS found FROM dbo.MayTram WHERE maMay = @id');
    if (!exists.recordset.length) throw httpError(404, 'Không tìm thấy máy trạm.');
    throw httpError(409, 'Máy đang có phiên sử dụng; hãy kết thúc phiên trước.');
  }
  res.json({ id, status });
});

app.get('/api/members', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT TOP (200) maHV AS id, hoTen AS name, soDienThoai AS phone,
           email, soDu AS balance, trangThai AS status,
           CAST(CASE WHEN matKhauHash IS NOT NULL AND matKhauSalt IS NOT NULL THEN 1 ELSE 0 END AS bit) AS hasPassword
    FROM dbo.HoiVien
    ORDER BY hoTen, maHV
  `);
  res.json(result.recordset);
});

app.get('/api/members/:id', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const pool = await poolPromise;
  const result = await pool.request().input('id', sql.VarChar(20), id).query(`
      SELECT maHV AS id, hoTen AS name, soDienThoai AS phone,
             email, soDu AS balance, trangThai AS status
      FROM dbo.HoiVien
      WHERE maHV = @id
    `);
  if (!result.recordset.length) throw httpError(404, 'Không tìm thấy hội viên.');
  res.json(result.recordset[0]);
});

app.post('/api/members/:id/topups', async (req, res) => {
  const memberId = cleanText(req.params.id, 20);
  const body = req.body || {};
  const amount = Number(body.amount);
  const method = cleanText(body.method, 30);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000000) {
    throw httpError(400, 'Số tiền nạp phải lớn hơn 0 và không vượt quá 1 tỷ đồng.');
  }
  if (!['Tiền mặt', 'QR'].includes(method))
    throw httpError(400, 'Chọn tiền mặt hoặc QR cho giao dịch nạp tiền.');

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const memberResult = await new sql.Request(transaction)
      .input('id', sql.VarChar(20), memberId)
      .query(
        "SELECT maHV FROM dbo.HoiVien WITH (UPDLOCK, ROWLOCK) WHERE maHV = @id AND trangThai = 'Active'"
      );
    if (!memberResult.recordset.length)
      throw httpError(404, 'Không tìm thấy hội viên đang hoạt động.');

    await new sql.Request(transaction)
      .input('id', sql.VarChar(20), memberId)
      .input('amount', sql.Decimal(14, 2), amount)
      .input('transactionId', sql.VarChar(20), randomId('GD'))
      .input('method', sql.NVarChar(30), method).query(`
        UPDATE dbo.HoiVien SET soDu = soDu + @amount WHERE maHV = @id;
        INSERT dbo.LichSuGiaoDich (maGD, maHV, loaiGD, soTien, phuongThuc, noiDung)
        VALUES (@transactionId, @id, N'Nạp tiền', @amount, @method, N'Nạp tiền tại quầy');
      `);
    await transaction.commit();
    const result = await pool
      .request()
      .input('id', sql.VarChar(20), memberId)
      .query('SELECT soDu AS balance FROM dbo.HoiVien WHERE maHV = @id');
    res.status(201).json({ memberId, amount, method, balance: result.recordset[0].balance });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.post('/api/members', async (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, 120);
  const phone = cleanText(body.phone, 20);
  const email = cleanText(body.email, 160, true);
  const password = cleanPassword(body.password);
  if (!name) throw httpError(400, 'Vui lòng nhập họ tên hội viên.');
  if (!phone) throw httpError(400, 'Vui lòng nhập số điện thoại hợp lệ.');
  if (!password) throw httpError(400, 'Mật khẩu phải có từ 8 đến 128 ký tự.');
  if (password !== body.confirmPassword) throw httpError(400, 'Mật khẩu xác nhận không khớp.');
  if (body.email && !email) throw httpError(400, 'Email quá dài hoặc không hợp lệ.');
  if (!/^[0-9+(). -]{7,20}$/.test(phone)) throw httpError(400, 'Số điện thoại không hợp lệ.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw httpError(400, 'Email không hợp lệ.');

  const pool = await poolPromise;
  const duplicatePhone = await pool
    .request()
    .input('phone', sql.VarChar(20), phone)
    .query('SELECT 1 AS found FROM dbo.HoiVien WHERE soDienThoai = @phone');
  if (duplicatePhone.recordset.length) throw httpError(409, 'Số điện thoại này đã được đăng ký.');

  const id = `HV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const credentials = await hashMemberPassword(password);
  try {
    await pool
      .request()
      .input('id', sql.VarChar(20), id)
      .input('name', sql.NVarChar(120), name)
      .input('phone', sql.VarChar(20), phone)
      .input('passwordSalt', sql.VarChar(32), credentials.salt)
      .input('passwordHash', sql.VarChar(128), credentials.hash)
      .input('email', sql.VarChar(160), email)
      .input('balance', sql.Decimal(14, 2), 0)
      .input('status', sql.VarChar(20), 'Active').query(`
        INSERT dbo.HoiVien (maHV, hoTen, soDienThoai, matKhauSalt, matKhauHash, email, soDu, trangThai)
        VALUES (@id, @name, @phone, @passwordSalt, @passwordHash, @email, @balance, @status)
      `);
  } catch (error) {
    if (error.number === 2601 || error.number === 2627) {
      throw httpError(409, 'Số điện thoại này đã được đăng ký.');
    }
    throw error;
  }
  res.status(201).json({ id, name, phone, email, balance: 0, status: 'Active' });
});

app.post('/api/members/:id/password', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const password = cleanPassword(req.body?.password);
  if (!password) throw httpError(400, 'Mật khẩu phải có từ 8 đến 128 ký tự.');
  if (password !== req.body?.confirmPassword) throw httpError(400, 'Mật khẩu xác nhận không khớp.');

  const credentials = await hashMemberPassword(password);
  const pool = await poolPromise;
  const result = await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .input('passwordSalt', sql.VarChar(32), credentials.salt)
    .input('passwordHash', sql.VarChar(128), credentials.hash).query(`
      UPDATE dbo.HoiVien
      SET matKhauSalt = @passwordSalt, matKhauHash = @passwordHash
      WHERE maHV = @id;
      SELECT @@ROWCOUNT AS affectedRows;
    `);
  if (!result.recordset[0].affectedRows) throw httpError(404, 'Không tìm thấy hội viên.');
  res.json({ id, hasPassword: true });
});

app.post('/api/member-login', async (req, res) => {
  const body = req.body || {};
  const phone = cleanText(body.phone, 20);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!phone || !password || password.length > 128) {
    throw httpError(400, 'Nhập số điện thoại và mật khẩu.');
  }

  const pool = await poolPromise;
  const memberResult = await pool.request().input('phone', sql.VarChar(20), phone).query(`
      SELECT maHV AS id, hoTen AS name, soDienThoai AS phone,
             email, soDu AS balance, trangThai AS status,
             matKhauSalt AS passwordSalt, matKhauHash AS passwordHash
      FROM dbo.HoiVien
      WHERE soDienThoai = @phone
    `);
  if (!memberResult.recordset.length)
    throw httpError(401, 'Số điện thoại hoặc mật khẩu không đúng.');

  const { passwordSalt, passwordHash, ...member } = memberResult.recordset[0];
  if (
    !passwordSalt ||
    !passwordHash ||
    !(await verifyMemberPassword(password, passwordSalt, passwordHash))
  ) {
    throw httpError(
      401,
      'Số điện thoại hoặc mật khẩu không đúng. Nếu chưa được cấp mật khẩu, liên hệ quản trị viên.'
    );
  }
  if (member.status !== 'Active') throw httpError(403, 'Tài khoản hội viên đang bị khóa.');
  const dashboard = await loadMemberDashboard(member.id);
  if (!dashboard) throw httpError(403, 'Tài khoản hội viên đang bị khóa.');

  const adminUsername = req.session.adminUsername;
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  if (adminUsername) req.session.adminUsername = adminUsername;
  req.session.memberId = member.id;
  res.json(dashboard);
});

app.get('/api/member-session', async (req, res) => {
  if (!req.session.memberId) return res.json({ authenticated: false });
  const dashboard = await loadMemberDashboard(req.session.memberId);
  if (!dashboard) {
    delete req.session.memberId;
    return res.json({ authenticated: false });
  }
  res.json({ authenticated: true, ...dashboard });
});

app.post('/api/member-logout', (req, res) => {
  delete req.session.memberId;
  res.json({ authenticated: false });
});

app.get('/api/rates', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT maGia AS id, tenKhungGio AS name, donGia AS hourlyRate,
           CONVERT(char(5), thoiGianBatDau, 108) AS startsAt,
           CONVERT(char(5), thoiGianKetThuc, 108) AS endsAt,
           ngayApDung AS days, dangApDung AS isActive
    FROM dbo.BangGiaKhungGio
    ORDER BY thoiGianBatDau
  `);
  res.json(result.recordset);
});

app.post('/api/rates', async (req, res) => {
  const body = req.body || {};
  const name = cleanText(body.name, 80);
  const startsAt = cleanTime(body.startsAt);
  const endsAt = cleanTime(body.endsAt);
  const hourlyRate = Number(body.hourlyRate);
  if (
    !name ||
    !startsAt ||
    !endsAt ||
    startsAt === endsAt ||
    !Number.isFinite(hourlyRate) ||
    hourlyRate <= 0 ||
    hourlyRate > 100000000
  ) {
    throw httpError(400, 'Nhập tên, giờ bắt đầu, giờ kết thúc và đơn giá hợp lệ.');
  }
  const pool = await poolPromise;
  if (await hasOverlappingRate(pool.request(), startsAt, endsAt)) {
    throw httpError(409, 'Khung giờ bị trùng với một mức giá đang áp dụng.');
  }
  const id = randomId('GIA');
  await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .input('name', sql.NVarChar(80), name)
    .input('hourlyRate', sql.Decimal(12, 2), hourlyRate)
    .input('startsAt', sql.Time, startsAt)
    .input('endsAt', sql.Time, endsAt)
    .input('days', sql.VarChar(20), 'Hang ngay').query(`
      INSERT dbo.BangGiaKhungGio (maGia, tenKhungGio, donGia, thoiGianBatDau, thoiGianKetThuc, ngayApDung)
      VALUES (@id, @name, @hourlyRate, @startsAt, @endsAt, @days)
    `);
  res.status(201).json({ id, name, hourlyRate, startsAt, endsAt });
});

app.patch('/api/rates/:id/status', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const isActive = req.body?.isActive;
  if (!id || typeof isActive !== 'boolean') {
    throw httpError(400, 'Mã khung giờ hoặc trạng thái không hợp lệ.');
  }

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const rateResult = await new sql.Request(transaction).input('id', sql.VarChar(20), id).query(`
        SELECT maGia, CONVERT(char(5), thoiGianBatDau, 108) AS startsAt,
               CONVERT(char(5), thoiGianKetThuc, 108) AS endsAt, dangApDung AS isActive
        FROM dbo.BangGiaKhungGio WITH (UPDLOCK, HOLDLOCK)
        WHERE maGia = @id
      `);
    if (!rateResult.recordset.length) throw httpError(404, 'Không tìm thấy khung giờ.');

    const rate = rateResult.recordset[0];
    if (
      isActive &&
      !rate.isActive &&
      (await hasOverlappingRate(
        new sql.Request(transaction),
        cleanTime(rate.startsAt),
        cleanTime(rate.endsAt),
        id
      ))
    ) {
      throw httpError(
        409,
        'Không thể kích hoạt vì khung giờ bị trùng với một mức giá đang áp dụng.'
      );
    }

    await new sql.Request(transaction)
      .input('id', sql.VarChar(20), id)
      .input('isActive', sql.Bit, isActive)
      .query('UPDATE dbo.BangGiaKhungGio SET dangApDung = @isActive WHERE maGia = @id');
    await transaction.commit();
    res.json({ id, isActive });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.delete('/api/rates/:id', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  if (!id) throw httpError(400, 'Mã khung giờ không hợp lệ.');

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const rateResult = await new sql.Request(transaction)
      .input('id', sql.VarChar(20), id)
      .query('SELECT maGia FROM dbo.BangGiaKhungGio WITH (UPDLOCK, HOLDLOCK) WHERE maGia = @id');
    if (!rateResult.recordset.length) throw httpError(404, 'Không tìm thấy khung giờ cần xóa.');

    const sessionResult = await new sql.Request(transaction)
      .input('id', sql.VarChar(20), id)
      .query(
        'SELECT TOP (1) maPhien FROM dbo.PhienSuDung WITH (UPDLOCK, HOLDLOCK) WHERE maGia = @id'
      );
    if (sessionResult.recordset.length) {
      throw httpError(409, 'Không thể xóa khung giờ vì đã được phiên sử dụng ghi nhận.');
    }

    await new sql.Request(transaction)
      .input('id', sql.VarChar(20), id)
      .query('DELETE FROM dbo.BangGiaKhungGio WHERE maGia = @id');
    await transaction.commit();
    res.json({ deleted: true, id });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.post('/api/sessions', async (req, res) => {
  const body = req.body || {};
  const memberId = cleanText(body.memberId, 20);
  const machineId = cleanText(body.machineId, 20);
  if (!memberId || !machineId) throw httpError(400, 'Chọn hội viên và máy trạm để bắt đầu phiên.');

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const memberResult = await new sql.Request(transaction)
      .input('id', sql.VarChar(20), memberId)
      .query(
        `SELECT maHV FROM dbo.HoiVien WITH (UPDLOCK, ROWLOCK) WHERE maHV = @id AND trangThai = 'Active'`
      );
    if (!memberResult.recordset.length)
      throw httpError(404, 'Không tìm thấy hội viên đang hoạt động.');

    const machineResult = await new sql.Request(transaction)
      .input('id', sql.VarChar(20), machineId)
      .query(
        `SELECT maMay FROM dbo.MayTram WITH (UPDLOCK, ROWLOCK) WHERE maMay = @id AND trangThai = N'Trống'`
      );
    if (!machineResult.recordset.length)
      throw httpError(409, 'Máy không tồn tại hoặc hiện không ở trạng thái trống.');

    const rateResult = await new sql.Request(transaction).query(`
      DECLARE @now time = CAST(SYSDATETIME() AS time);
      SELECT TOP (1) maGia, donGia
      FROM dbo.BangGiaKhungGio
      WHERE dangApDung = 1
        AND ((thoiGianBatDau <= thoiGianKetThuc AND @now >= thoiGianBatDau AND @now < thoiGianKetThuc)
         OR (thoiGianBatDau > thoiGianKetThuc AND (@now >= thoiGianBatDau OR @now < thoiGianKetThuc))
        )
      ORDER BY donGia, maGia
    `);
    if (!rateResult.recordset.length) {
      throw httpError(
        409,
        'Chưa có khung giá đang áp dụng cho thời điểm này. Vào Cài đặt giá giờ để thêm hoặc kích hoạt khung giá.'
      );
    }

    const sessionId = randomId('PS');
    const rate = rateResult.recordset[0];
    await new sql.Request(transaction)
      .input('sessionId', sql.VarChar(20), sessionId)
      .input('memberId', sql.VarChar(20), memberId)
      .input('machineId', sql.VarChar(20), machineId)
      .input('rateId', sql.VarChar(20), rate.maGia).query(`
        INSERT dbo.PhienSuDung (maPhien, maHV, maMay, maGia, thoiGianBatDau, chiPhi)
        VALUES (@sessionId, @memberId, @machineId, @rateId, SYSDATETIME(), 0);
        UPDATE dbo.MayTram SET trangThai = N'Đang sử dụng' WHERE maMay = @machineId;
      `);
    await transaction.commit();
    res.status(201).json({ id: sessionId, memberId, machineId, hourlyRate: rate.donGia });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.post('/api/sessions/:id/stop', async (req, res) => {
  const sessionId = cleanText(req.params.id, 20);
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const sessionResult = await new sql.Request(transaction).input('id', sql.VarChar(20), sessionId)
      .query(`
        SELECT p.maPhien, p.maMay, p.thoiGianBatDau, g.donGia
        FROM dbo.PhienSuDung p WITH (UPDLOCK, ROWLOCK)
        INNER JOIN dbo.BangGiaKhungGio g ON g.maGia = p.maGia
        WHERE p.maPhien = @id AND p.thoiGianKetThuc IS NULL
      `);
    if (!sessionResult.recordset.length)
      throw httpError(404, 'Không tìm thấy phiên sử dụng đang hoạt động.');
    const session = sessionResult.recordset[0];
    const seconds = Math.max(
      0,
      Math.floor((Date.now() - new Date(session.thoiGianBatDau).getTime()) / 1000)
    );
    const usedHours = seconds / 3600;
    const roundedMinutes = Math.ceil(seconds / 60);
    const timeCost = Math.round(((roundedMinutes * Number(session.donGia)) / 60) * 100) / 100;
    const orderResult = await new sql.Request(transaction).input('id', sql.VarChar(20), sessionId)
      .query(`
        SELECT COALESCE(SUM(tongTien), 0) AS foodTotal
        FROM dbo.DonHangFB
        WHERE maPhien = @id AND trangThai <> N'Đã hủy'
      `);
    const foodTotal = Number(orderResult.recordset[0].foodTotal);
    const invoiceId = randomId('HD');
    const total = timeCost + foodTotal;

    await new sql.Request(transaction)
      .input('sessionId', sql.VarChar(20), sessionId)
      .input('usedHours', sql.Decimal(10, 2), usedHours)
      .input('timeCost', sql.Decimal(14, 2), timeCost).query(`
        UPDATE dbo.PhienSuDung
        SET thoiGianKetThuc = SYSDATETIME(), thoiGianSuDung = @usedHours, chiPhi = @timeCost
        WHERE maPhien = @sessionId
      `);
    await new sql.Request(transaction)
      .input('invoiceId', sql.VarChar(20), invoiceId)
      .input('sessionId', sql.VarChar(20), sessionId)
      .input('timeCost', sql.Decimal(14, 2), timeCost)
      .input('foodTotal', sql.Decimal(14, 2), foodTotal)
      .input('total', sql.Decimal(14, 2), total).query(`
        INSERT dbo.HoaDon (maHoaDon, maPhien, tienGio, tienFB, tienGiam, tongThanhToan, trangThai)
        VALUES (@invoiceId, @sessionId, @timeCost, @foodTotal, 0, @total, N'Chưa thanh toán');
        UPDATE dbo.DonHangFB SET maHoaDon = @invoiceId WHERE maPhien = @sessionId AND maHoaDon IS NULL;
        UPDATE dbo.MayTram
        SET trangThai = N'Trống'
        WHERE maMay = (SELECT maMay FROM dbo.PhienSuDung WHERE maPhien = @sessionId);
      `);
    await transaction.commit();
    res.json({ id: invoiceId, sessionId, timeCost, foodTotal, total, status: 'Chưa thanh toán' });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.get('/api/menu', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT maMon AS id, tenMon AS name, giaBan AS price, loaiMon AS category,
           hinhAnh AS image, trangThai AS status
    FROM dbo.MenuFB
    WHERE trangThai = N'Đang bán'
    ORDER BY loaiMon, tenMon
  `);
  res.json(result.recordset);
});

app.post('/api/menu', imageUpload.single('imageFile'), async (req, res) => {
  let imageSaved = false;
  try {
    const name = cleanText(req.body?.name, 120);
    const category = cleanText(req.body?.category, 60);
    const price = Number(req.body?.price);
    if (!name || !category || !Number.isFinite(price) || price <= 0 || price > 100000000) {
      throw httpError(400, 'Tên món, nhóm món và giá bán hợp lệ là bắt buộc.');
    }

    const imageUrl = cleanImageUrl(req.body?.imageUrl);
    if (req.file && imageUrl) {
      throw httpError(400, 'Chỉ chọn tải ảnh lên hoặc nhập URL, không chọn cả hai.');
    }
    if (req.file && !(await isSupportedImage(req.file))) {
      throw httpError(400, 'Tệp tải lên không phải ảnh JPG, PNG hoặc WebP hợp lệ.');
    }
    const image = req.file ? `/uploads/${req.file.filename}` : imageUrl;
    const pool = await poolPromise;
    const id = `MON-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    await pool
      .request()
      .input('id', sql.VarChar(20), id)
      .input('name', sql.NVarChar(120), name)
      .input('category', sql.NVarChar(60), category)
      .input('price', sql.Decimal(12, 2), price)
      .input('image', sql.NVarChar(500), image)
      .input('status', sql.NVarChar(20), 'Đang bán').query(`
        INSERT dbo.MenuFB (maMon, tenMon, giaBan, loaiMon, hinhAnh, trangThai)
        VALUES (@id, @name, @price, @category, @image, @status)
      `);
    imageSaved = true;
    res.status(201).json({ id, name, category, price, image, status: 'Đang bán' });
  } catch (error) {
    if (req.file && !imageSaved) await removeUploadedFile(req.file);
    throw error;
  }
});

app.get('/api/orders', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT TOP (100) d.maDon AS id, d.tongTien AS total, d.trangThai AS status,
           d.ngayTao AS createdAt, m.tenMay AS machineName,
           h.hoTen AS memberName, d.maPhien AS sessionId,
           COALESCE(lines.items, N'') AS items
    FROM dbo.DonHangFB d
    LEFT JOIN dbo.PhienSuDung p ON p.maPhien = d.maPhien
    LEFT JOIN dbo.MayTram m ON m.maMay = p.maMay
    LEFT JOIN dbo.HoiVien h ON h.maHV = p.maHV
    OUTER APPLY (
      SELECT STRING_AGG(CONCAT(c.soLuong, N' × ', f.tenMon), N', ') AS items
      FROM dbo.ChiTietDonHang c
      INNER JOIN dbo.MenuFB f ON f.maMon = c.maMon
      WHERE c.maDon = d.maDon
    ) lines
    ORDER BY d.ngayTao DESC
  `);
  res.json(result.recordset);
});

app.post('/api/orders', async (req, res) => {
  const body = req.body || {};
  const machineId = cleanText(body.machineId, 20);
  const items = body.items;
  if (!machineId || !Array.isArray(items) || items.length === 0 || items.length > 30) {
    throw httpError(400, 'Đơn hàng cần có máy trạm và ít nhất một món.');
  }
  for (const item of items) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 50
    ) {
      throw httpError(400, 'Thông tin món trong đơn không hợp lệ.');
    }
  }
  if (new Set(items.map((item) => item.id)).size !== items.length) {
    throw httpError(400, 'Mỗi món chỉ được xuất hiện một lần trong danh sách đơn.');
  }

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const activeSession = await new sql.Request(transaction)
      .input('machineId', sql.VarChar(20), machineId)
      .input('memberId', sql.VarChar(20), req.session.memberId || null).query(`
        SELECT TOP (1) maPhien, maHV
        FROM dbo.PhienSuDung WITH (UPDLOCK, ROWLOCK)
        WHERE maMay = @machineId AND thoiGianKetThuc IS NULL
          AND (@memberId IS NULL OR maHV = @memberId)
        ORDER BY thoiGianBatDau DESC
      `);
    if (!activeSession.recordset.length)
      throw httpError(409, 'Máy này chưa có phiên sử dụng đang hoạt động.');

    const selectedItems = [];
    let total = 0;
    for (const item of items) {
      const menuItem = await new sql.Request(transaction).input('id', sql.VarChar(20), item.id)
        .query(`
          SELECT maMon, tenMon, giaBan
          FROM dbo.MenuFB
          WHERE maMon = @id AND trangThai = N'Đang bán'
        `);
      if (!menuItem.recordset.length)
        throw httpError(400, `Không tìm thấy món đang bán: ${item.id}.`);
      const row = menuItem.recordset[0];
      const lineTotal = Number(row.giaBan) * item.quantity;
      total += lineTotal;
      selectedItems.push({ ...row, quantity: item.quantity, lineTotal });
    }

    const orderId = `DH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    await new sql.Request(transaction)
      .input('orderId', sql.VarChar(20), orderId)
      .input('sessionId', sql.VarChar(20), activeSession.recordset[0].maPhien)
      .input('total', sql.Decimal(14, 2), total)
      .input('status', sql.NVarChar(30), 'Mới').query(`
        INSERT dbo.DonHangFB (maDon, maPhien, tongTien, trangThai)
        VALUES (@orderId, @sessionId, @total, @status)
      `);

    for (const item of selectedItems) {
      await new sql.Request(transaction)
        .input('orderId', sql.VarChar(20), orderId)
        .input('itemId', sql.VarChar(20), item.maMon)
        .input('quantity', sql.Int, item.quantity)
        .input('price', sql.Decimal(12, 2), item.giaBan)
        .input('lineTotal', sql.Decimal(14, 2), item.lineTotal).query(`
          INSERT dbo.ChiTietDonHang (maDon, maMon, soLuong, donGiaTaiDiemMua, thanhTien)
          VALUES (@orderId, @itemId, @quantity, @price, @lineTotal)
        `);
    }
    await transaction.commit();
    res
      .status(201)
      .json({ id: orderId, sessionId: activeSession.recordset[0].maPhien, total, status: 'Mới' });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.patch('/api/orders/:id/status', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const status = cleanText(req.body?.status, 30);
  const allowedStatuses = ['Đang chuẩn bị', 'Đã giao', 'Đã hủy'];
  if (!allowedStatuses.includes(status)) throw httpError(400, 'Trạng thái đơn hàng không hợp lệ.');

  const pool = await poolPromise;
  const currentResult = await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .query('SELECT trangThai FROM dbo.DonHangFB WHERE maDon = @id');
  if (!currentResult.recordset.length) throw httpError(404, 'Không tìm thấy đơn hàng.');
  const currentStatus = currentResult.recordset[0].trangThai;
  const validTransition =
    (currentStatus === 'Mới' && ['Đang chuẩn bị', 'Đã hủy'].includes(status)) ||
    (currentStatus === 'Đang chuẩn bị' && ['Đã giao', 'Đã hủy'].includes(status));
  if (!validTransition)
    throw httpError(409, `Không thể chuyển đơn từ trạng thái "${currentStatus}" sang "${status}".`);

  const result = await pool
    .request()
    .input('id', sql.VarChar(20), id)
    .input('currentStatus', sql.NVarChar(30), currentStatus)
    .input('status', sql.NVarChar(30), status).query(`
      UPDATE dbo.DonHangFB SET trangThai = @status WHERE maDon = @id AND trangThai = @currentStatus;
      SELECT @@ROWCOUNT AS affectedRows;
    `);
  if (!result.recordset[0].affectedRows)
    throw httpError(409, 'Đơn hàng vừa được thay đổi. Tải lại dữ liệu trước khi thử lại.');
  res.json({ id, status });
});

app.get('/api/invoices', async (req, res) => {
  const pool = await poolPromise;
  const result = await pool.request().query(`
    SELECT TOP (100) h.maHoaDon AS id, h.ngayLap AS createdAt,
           h.tienGio AS timeCost, h.tienFB AS foodTotal,
           h.tongThanhToan AS total, h.phuongThuc AS method,
           h.trangThai AS status, v.hoTen AS memberName, m.tenMay AS machineName
    FROM dbo.HoaDon h
    LEFT JOIN dbo.PhienSuDung p ON p.maPhien = h.maPhien
    LEFT JOIN dbo.HoiVien v ON v.maHV = p.maHV
    LEFT JOIN dbo.MayTram m ON m.maMay = p.maMay
    ORDER BY h.ngayLap DESC
  `);
  res.json(result.recordset);
});

app.post('/api/invoices/:id/pay', async (req, res) => {
  const id = cleanText(req.params.id, 20);
  const method = cleanText(req.body?.method, 30);
  if (!['Tiền mặt', 'QR', 'Tài khoản'].includes(method)) {
    throw httpError(400, 'Chọn phương thức thanh toán hợp lệ.');
  }
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    const invoiceResult = await new sql.Request(transaction).input('id', sql.VarChar(20), id)
      .query(`
        SELECT h.maHoaDon, h.tongThanhToan, h.trangThai, p.maHV
        FROM dbo.HoaDon h WITH (UPDLOCK, ROWLOCK)
        LEFT JOIN dbo.PhienSuDung p ON p.maPhien = h.maPhien
        WHERE h.maHoaDon = @id
      `);
    if (!invoiceResult.recordset.length) throw httpError(404, 'Không tìm thấy hóa đơn.');
    const invoice = invoiceResult.recordset[0];
    if (invoice.trangThai === 'Đã thanh toán')
      throw httpError(409, 'Hóa đơn này đã được thanh toán.');
    if (method === 'Tài khoản' && !invoice.maHV)
      throw httpError(409, 'Hóa đơn này không gắn với hội viên.');
    if (method === 'Tài khoản') {
      const memberResult = await new sql.Request(transaction)
        .input('id', sql.VarChar(20), invoice.maHV)
        .query('SELECT soDu FROM dbo.HoiVien WITH (UPDLOCK, ROWLOCK) WHERE maHV = @id');
      if (
        !memberResult.recordset.length ||
        Number(memberResult.recordset[0].soDu) < Number(invoice.tongThanhToan)
      ) {
        throw httpError(409, 'Số dư hội viên không đủ thanh toán hóa đơn.');
      }
      await new sql.Request(transaction)
        .input('id', sql.VarChar(20), invoice.maHV)
        .input('amount', sql.Decimal(14, 2), invoice.tongThanhToan)
        .query('UPDATE dbo.HoiVien SET soDu = soDu - @amount WHERE maHV = @id');
    }

    await new sql.Request(transaction)
      .input('id', sql.VarChar(20), id)
      .input('method', sql.NVarChar(30), method)
      .input('memberId', sql.VarChar(20), invoice.maHV)
      .input('amount', sql.Decimal(14, 2), invoice.tongThanhToan)
      .input('transactionId', sql.VarChar(20), randomId('GD')).query(`
        UPDATE dbo.HoaDon SET trangThai = N'Đã thanh toán', phuongThuc = @method WHERE maHoaDon = @id;
        IF @memberId IS NOT NULL
          INSERT dbo.LichSuGiaoDich (maGD, maHV, loaiGD, soTien, phuongThuc, noiDung)
          VALUES (@transactionId, @memberId, N'Thanh toán hóa đơn', -@amount, @method, CONCAT(N'Hóa đơn ', @id));
      `);
    await transaction.commit();
    res.json({ id, method, total: invoice.tongThanhToan, status: 'Đã thanh toán' });
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'API không tồn tại.' }));
app.use((error, req, res, next) => {
  console.error(error);
  const status =
    error instanceof multer.MulterError
      ? error.code === 'LIMIT_FILE_SIZE'
        ? 413
        : 400
      : Number.isInteger(error.status)
        ? error.status
        : 500;
  const message =
    error instanceof multer.MulterError
      ? error.code === 'LIMIT_FILE_SIZE'
        ? 'Ảnh tải lên không được vượt quá 5 MB.'
        : 'Chỉ tải lên một ảnh cho mỗi món.'
      : error.message;
  res.status(status).json({
    error: status < 500 ? message : 'Lỗi máy chủ khi xử lý dữ liệu. Kiểm tra log của server.',
  });
});

async function loadMemberDashboard(memberId) {
  const pool = await poolPromise;
  const memberResult = await pool.request().input('memberId', sql.VarChar(20), memberId).query(`
      SELECT maHV AS id, hoTen AS name, soDienThoai AS phone,
             email, soDu AS balance, trangThai AS status
      FROM dbo.HoiVien
      WHERE maHV = @memberId AND trangThai = 'Active'
    `);
  if (!memberResult.recordset.length) return null;

  const [sessionResult, transactionsResult] = await Promise.all([
    pool.request().input('memberId', sql.VarChar(20), memberId).query(`
      SELECT TOP (1) p.maPhien AS id, p.maMay AS machineId, p.thoiGianBatDau AS startedAt,
             p.chiPhi AS cost, m.tenMay AS machineName, m.loaiMay AS machineType,
             g.donGia AS hourlyRate
      FROM dbo.PhienSuDung p
      INNER JOIN dbo.MayTram m ON m.maMay = p.maMay
      LEFT JOIN dbo.BangGiaKhungGio g ON g.maGia = p.maGia
      WHERE p.maHV = @memberId AND p.thoiGianKetThuc IS NULL
      ORDER BY p.thoiGianBatDau DESC
    `),
    pool.request().input('memberId', sql.VarChar(20), memberId).query(`
      SELECT TOP (10) id, type, amount, method, createdAt, note
      FROM (
        SELECT maGD AS id, loaiGD AS type, soTien AS amount,
               phuongThuc AS method, thoiGian AS createdAt, noiDung AS note
        FROM dbo.LichSuGiaoDich
        WHERE maHV = @memberId
        UNION ALL
        SELECT h.maHoaDon AS id, N'Hóa đơn sử dụng máy' AS type,
               h.tongThanhToan AS amount, h.phuongThuc AS method,
               h.ngayLap AS createdAt, CONCAT(N'Mã hóa đơn: ', h.maHoaDon) AS note
        FROM dbo.HoaDon h
        INNER JOIN dbo.PhienSuDung p ON p.maPhien = h.maPhien
        WHERE p.maHV = @memberId
      ) recent
      ORDER BY createdAt DESC
    `),
  ]);
  return {
    member: memberResult.recordset[0],
    session: sessionResult.recordset[0] || null,
    transactions: transactionsResult.recordset,
  };
}

function requireAdminPage(req, res, next) {
  if (req.session.adminUsername) return next();
  res.redirect('/admin/login');
}

function cleanText(value, maxLength, optional = false) {
  if (optional && (value === undefined || value === null || value === '')) return null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= maxLength ? text : null;
}

function cleanPassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128 ? value : null;
}

function deriveMemberPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      64,
      { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (error, derivedKey) => {
        if (error) reject(error);
        else resolve(derivedKey);
      }
    );
  });
}

async function hashMemberPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await deriveMemberPassword(password, salt);
  return { salt: salt.toString('hex'), hash: hash.toString('hex') };
}

async function verifyMemberPassword(password, saltHex, hashHex) {
  const salt = Buffer.from(saltHex, 'hex');
  const expectedHash = Buffer.from(hashHex, 'hex');
  if (salt.length !== 16 || expectedHash.length !== 64) {
    throw new Error('Stored member password credentials have an invalid format.');
  }
  const actualHash = await deriveMemberPassword(password, salt);
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

function cleanImageUrl(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw httpError(400, 'URL hình ảnh không hợp lệ.');
  }
  const text = value.trim();
  if (!text) return null;
  if (text.length > 500) {
    throw httpError(400, 'URL hình ảnh không được vượt quá 500 ký tự.');
  }
  let url;
  try {
    url = new URL(text);
  } catch {
    throw httpError(400, 'URL hình ảnh phải là địa chỉ HTTP hoặc HTTPS hợp lệ.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw httpError(400, 'URL hình ảnh phải là địa chỉ HTTP hoặc HTTPS hợp lệ.');
  }
  return url.href;
}

async function isSupportedImage(file) {
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (file.mimetype === 'image/jpeg') {
      return bytesRead >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
    }
    if (file.mimetype === 'image/png') {
      return bytesRead >= 8 && header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    }
    return (
      file.mimetype === 'image/webp' &&
      bytesRead >= 12 &&
      header.toString('ascii', 0, 4) === 'RIFF' &&
      header.toString('ascii', 8, 12) === 'WEBP'
    );
  } finally {
    await handle.close();
  }
}

async function removeUploadedFile(file) {
  try {
    await fs.promises.unlink(file.path);
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Không thể xóa ảnh tải lên sau lỗi:', error);
  }
}

function cleanTime(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return `${value}:00`;
}

async function hasOverlappingRate(request, startsAt, endsAt, excludeId = null) {
  const result = await request
    .input('startsAt', sql.Time, startsAt)
    .input('endsAt', sql.Time, endsAt)
    .input('excludeId', sql.VarChar(20), excludeId).query(`
      DECLARE @newStart int = DATEDIFF(MINUTE, CAST('00:00' AS time), @startsAt);
      DECLARE @newEnd int = DATEDIFF(MINUTE, CAST('00:00' AS time), @endsAt);
      IF @newEnd <= @newStart SET @newEnd = @newEnd + 1440;
      SELECT COUNT(*) AS overlapCount
      FROM dbo.BangGiaKhungGio g
      CROSS JOIN (VALUES (-1440), (0), (1440)) shifts(offsetMinutes)
      CROSS APPLY (
        SELECT DATEDIFF(MINUTE, CAST('00:00' AS time), g.thoiGianBatDau) AS startMinute,
               DATEDIFF(MINUTE, CAST('00:00' AS time), g.thoiGianKetThuc) AS endMinute
      ) times
      WHERE g.dangApDung = 1
        AND (@excludeId IS NULL OR g.maGia <> @excludeId)
        AND @newStart < times.endMinute + CASE WHEN times.endMinute <= times.startMinute THEN 1440 ELSE 0 END + shifts.offsetMinutes
        AND times.startMinute + shifts.offsetMinutes < @newEnd
    `);
  return result.recordset[0].overlapCount > 0;
}

function randomId(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function start() {
  try {
    const pool = await poolPromise;
    await pool.request().query(`
      IF COL_LENGTH(N'dbo.BangGiaKhungGio', N'dangApDung') IS NULL
      BEGIN
        ALTER TABLE dbo.BangGiaKhungGio
        ADD dangApDung BIT NOT NULL CONSTRAINT DF_BangGia_dangApDung DEFAULT (1) WITH VALUES;
      END;
    `);
    const check = await pool.request().query('SELECT DB_NAME() AS databaseName');
    app.listen(port, host, () => {
      console.log(`CyberHub running at http://${host}:${port}`);
      console.log(`Connected to SQL Server database: ${check.recordset[0].databaseName}`);
    });
  } catch (error) {
    console.error(
      'Could not connect to SQL Server. Check DB_SERVER, DB_NAME and Windows permissions.',
      error
    );
    process.exitCode = 1;
  }
}

start();
