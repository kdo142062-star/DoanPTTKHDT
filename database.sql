/*
  CyberHub Internet Cafe
  SQL Server 2022 schema based on the ER diagram supplied by the user.
  Run this script on localhost\MSSQL2022 in SQL Server Management Studio.
*/
IF DB_ID(N'CyberHubCafe') IS NULL
    EXEC(N'CREATE DATABASE CyberHubCafe');
GO

USE CyberHubCafe;
GO

IF OBJECT_ID(N'dbo.NhanVien', N'U') IS NULL
CREATE TABLE dbo.NhanVien (
    maNV           VARCHAR(20)    NOT NULL PRIMARY KEY,
    hoTen          NVARCHAR(120)  NOT NULL,
    soDienThoai    VARCHAR(20)    NULL,
    email          VARCHAR(160)   NULL,
    ngayVaoLam     DATE           NOT NULL CONSTRAINT DF_NhanVien_ngayVaoLam DEFAULT (CONVERT(date, GETDATE())),
    luongGio       DECIMAL(12,2)  NOT NULL CONSTRAINT DF_NhanVien_luongGio DEFAULT (0)
);
GO

IF OBJECT_ID(N'dbo.HoiVien', N'U') IS NULL
CREATE TABLE dbo.HoiVien (
    maHV           VARCHAR(20)    NOT NULL PRIMARY KEY,
    hoTen          NVARCHAR(120)  NOT NULL,
    soDienThoai    VARCHAR(20)    NULL,
    matKhauSalt    VARCHAR(32)    NULL,
    matKhauHash    VARCHAR(128)   NULL,
    email          VARCHAR(160)   NULL,
    soCCCD         VARCHAR(20)    NULL,
    soDu           DECIMAL(14,2)  NOT NULL CONSTRAINT DF_HoiVien_soDu DEFAULT (0),
    trangThai      VARCHAR(20)    NOT NULL CONSTRAINT DF_HoiVien_trangThai DEFAULT ('Active'),
    CONSTRAINT CK_HoiVien_soDu CHECK (soDu >= 0)
);
GO

IF COL_LENGTH(N'dbo.HoiVien', N'matKhauSalt') IS NULL
    ALTER TABLE dbo.HoiVien ADD matKhauSalt VARCHAR(32) NULL;
GO

IF COL_LENGTH(N'dbo.HoiVien', N'matKhauHash') IS NULL
    ALTER TABLE dbo.HoiVien ADD matKhauHash VARCHAR(128) NULL;
GO

IF NOT EXISTS (
    SELECT 1 FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.HoiVien') AND name = N'UX_HoiVien_soDienThoai'
)
    CREATE UNIQUE INDEX UX_HoiVien_soDienThoai
        ON dbo.HoiVien (soDienThoai)
        WHERE soDienThoai IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.HoiVien', N'U') IS NOT NULL
   AND OBJECT_ID(N'dbo.DF_HoiVien_trangThai', N'D') IS NOT NULL
   AND OBJECT_DEFINITION(OBJECT_ID(N'dbo.DF_HoiVien_trangThai', N'D')) NOT LIKE '%Active%'
BEGIN
    ALTER TABLE dbo.HoiVien DROP CONSTRAINT DF_HoiVien_trangThai;
    ALTER TABLE dbo.HoiVien ADD CONSTRAINT DF_HoiVien_trangThai DEFAULT ('Active') FOR trangThai;
END;
GO

IF OBJECT_ID(N'dbo.MayTram', N'U') IS NULL
CREATE TABLE dbo.MayTram (
    maMay          VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenMay         NVARCHAR(80)   NOT NULL,
    loaiMay        NVARCHAR(60)   NOT NULL,
    ipAddress      VARCHAR(45)    NULL,
    trangThai      NVARCHAR(30)   NOT NULL CONSTRAINT DF_MayTram_trangThai DEFAULT (N'Trống')
);
GO

IF OBJECT_ID(N'dbo.BangGiaKhungGio', N'U') IS NULL
CREATE TABLE dbo.BangGiaKhungGio (
    maGia              VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenKhungGio        NVARCHAR(80)   NOT NULL,
    donGia             DECIMAL(12,2)  NOT NULL,
    thoiGianBatDau     TIME(0)        NOT NULL,
    thoiGianKetThuc    TIME(0)        NOT NULL,
    ngayApDung         VARCHAR(20)    NOT NULL CONSTRAINT DF_BangGia_ngayApDung DEFAULT ('Hang ngay'),
    dangApDung         BIT            NOT NULL CONSTRAINT DF_BangGia_dangApDung DEFAULT (1),
    CONSTRAINT CK_BangGia_donGia CHECK (donGia >= 0)
);
GO

IF COL_LENGTH(N'dbo.BangGiaKhungGio', N'dangApDung') IS NULL
    ALTER TABLE dbo.BangGiaKhungGio
    ADD dangApDung BIT NOT NULL CONSTRAINT DF_BangGia_dangApDung DEFAULT (1) WITH VALUES;
GO

IF OBJECT_ID(N'dbo.MenuFB', N'U') IS NULL
CREATE TABLE dbo.MenuFB (
    maMon          VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenMon         NVARCHAR(120)  NOT NULL,
    giaBan         DECIMAL(12,2)  NOT NULL,
    loaiMon        NVARCHAR(60)   NOT NULL,
    hinhAnh        NVARCHAR(500)  NULL,
    trangThai      NVARCHAR(20)   NOT NULL CONSTRAINT DF_MenuFB_trangThai DEFAULT (N'Đang bán'),
    CONSTRAINT CK_MenuFB_giaBan CHECK (giaBan >= 0)
);
GO

IF OBJECT_ID(N'dbo.NhaCungCap', N'U') IS NULL
CREATE TABLE dbo.NhaCungCap (
    maNCC          VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenNCC         NVARCHAR(150)  NOT NULL,
    soDienThoai    VARCHAR(20)    NULL,
    diaChi         NVARCHAR(300)  NULL
);
GO

IF OBJECT_ID(N'dbo.NguyenLieu', N'U') IS NULL
CREATE TABLE dbo.NguyenLieu (
    maNL                   VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenNguyenLieu          NVARCHAR(120)  NOT NULL,
    soLuongTon             DECIMAL(12,3)  NOT NULL CONSTRAINT DF_NguyenLieu_soLuongTon DEFAULT (0),
    donViTinh              NVARCHAR(30)   NOT NULL,
    mucCanhBaoTonKho       DECIMAL(12,3)  NOT NULL CONSTRAINT DF_NguyenLieu_mucCanhBao DEFAULT (0),
    CONSTRAINT CK_NguyenLieu_soLuong CHECK (soLuongTon >= 0 AND mucCanhBaoTonKho >= 0)
);
GO

IF OBJECT_ID(N'dbo.CaTruc', N'U') IS NULL
CREATE TABLE dbo.CaTruc (
    maCa               VARCHAR(20)    NOT NULL PRIMARY KEY,
    tenCa              NVARCHAR(80)   NOT NULL,
    thoiGianBatDau     DATETIME2(0)   NOT NULL,
    thoiGianKetThuc    DATETIME2(0)   NOT NULL,
    tienBanDau         DECIMAL(14,2)  NOT NULL CONSTRAINT DF_CaTruc_tienBanDau DEFAULT (0),
    tienThucTe         DECIMAL(14,2)  NULL,
    doanhThuThucTe     DECIMAL(14,2)  NULL
);
GO

IF OBJECT_ID(N'dbo.TaiKhoanQuanTri', N'U') IS NULL
CREATE TABLE dbo.TaiKhoanQuanTri (
    maTK              VARCHAR(20)    NOT NULL PRIMARY KEY,
    maNV              VARCHAR(20)    NULL,
    maHV              VARCHAR(20)    NULL,
    tenDangNhap       VARCHAR(80)    NOT NULL UNIQUE,
    matKhauHash       VARCHAR(255)   NOT NULL,
    vaiTro            NVARCHAR(40)   NOT NULL,
    trangThai         BIT            NOT NULL CONSTRAINT DF_TaiKhoan_trangThai DEFAULT (1),
    CONSTRAINT UQ_TaiKhoan_maNV UNIQUE (maNV),
    CONSTRAINT UQ_TaiKhoan_maHV UNIQUE (maHV),
    CONSTRAINT CK_TaiKhoan_chuThe CHECK ((maNV IS NOT NULL AND maHV IS NULL) OR (maNV IS NULL AND maHV IS NOT NULL)),
    CONSTRAINT FK_TaiKhoan_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV),
    CONSTRAINT FK_TaiKhoan_HoiVien FOREIGN KEY (maHV) REFERENCES dbo.HoiVien(maHV)
);
GO

IF OBJECT_ID(N'dbo.PhienSuDung', N'U') IS NULL
CREATE TABLE dbo.PhienSuDung (
    maPhien           VARCHAR(20)    NOT NULL PRIMARY KEY,
    maHV              VARCHAR(20)    NULL,
    maMay             VARCHAR(20)    NOT NULL,
    maGia             VARCHAR(20)    NULL,
    thoiGianBatDau    DATETIME2(0)   NOT NULL,
    thoiGianKetThuc   DATETIME2(0)   NULL,
    thoiGianSuDung    DECIMAL(10,2)  NULL,
    chiPhi            DECIMAL(14,2)  NOT NULL CONSTRAINT DF_PhienSuDung_chiPhi DEFAULT (0),
    CONSTRAINT FK_PhienSuDung_HoiVien FOREIGN KEY (maHV) REFERENCES dbo.HoiVien(maHV),
    CONSTRAINT FK_PhienSuDung_MayTram FOREIGN KEY (maMay) REFERENCES dbo.MayTram(maMay),
    CONSTRAINT FK_PhienSuDung_BangGia FOREIGN KEY (maGia) REFERENCES dbo.BangGiaKhungGio(maGia)
);
GO

IF OBJECT_ID(N'dbo.PhieuBaoHong', N'U') IS NULL
CREATE TABLE dbo.PhieuBaoHong (
    maPhieu             VARCHAR(20)    NOT NULL PRIMARY KEY,
    maMay               VARCHAR(20)    NOT NULL,
    maNV                VARCHAR(20)    NULL,
    moTa                NVARCHAR(500)  NOT NULL,
    thoiGianBao         DATETIME2(0)   NOT NULL CONSTRAINT DF_PhieuBaoHong_thoiGian DEFAULT (SYSDATETIME()),
    trangThai           NVARCHAR(30)   NOT NULL CONSTRAINT DF_PhieuBaoHong_trangThai DEFAULT (N'Mới'),
    hanHoanThanh        DATE           NULL,
    ghiChuSuaChua       NVARCHAR(500)  NULL,
    CONSTRAINT FK_PhieuBaoHong_MayTram FOREIGN KEY (maMay) REFERENCES dbo.MayTram(maMay),
    CONSTRAINT FK_PhieuBaoHong_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV)
);
GO

IF OBJECT_ID(N'dbo.VoucherKhuyenMai', N'U') IS NULL
CREATE TABLE dbo.VoucherKhuyenMai (
    maVoucher           VARCHAR(30)    NOT NULL PRIMARY KEY,
    tenVoucher          NVARCHAR(120)  NOT NULL,
    phanTramGiam        DECIMAL(5,2)   NOT NULL CONSTRAINT DF_Voucher_phanTram DEFAULT (0),
    soTienGiamToiDa     DECIMAL(12,2)  NULL,
    dieuKienSuDung      NVARCHAR(300)  NULL,
    ngayHetHan          DATETIME2(0)   NULL,
    CONSTRAINT CK_Voucher_phanTram CHECK (phanTramGiam BETWEEN 0 AND 100)
);
GO

IF OBJECT_ID(N'dbo.HoaDon', N'U') IS NULL
CREATE TABLE dbo.HoaDon (
    maHoaDon        VARCHAR(20)    NOT NULL PRIMARY KEY,
    maPhien         VARCHAR(20)    NULL,
    maVoucher       VARCHAR(30)    NULL,
    ngayLap         DATETIME2(0)   NOT NULL CONSTRAINT DF_HoaDon_ngayLap DEFAULT (SYSDATETIME()),
    tienGio         DECIMAL(14,2)  NOT NULL CONSTRAINT DF_HoaDon_tienGio DEFAULT (0),
    tienFB          DECIMAL(14,2)  NOT NULL CONSTRAINT DF_HoaDon_tienFB DEFAULT (0),
    tienGiam        DECIMAL(14,2)  NOT NULL CONSTRAINT DF_HoaDon_tienGiam DEFAULT (0),
    tongThanhToan   DECIMAL(14,2)  NOT NULL CONSTRAINT DF_HoaDon_tong DEFAULT (0),
    phuongThuc      NVARCHAR(30)   NULL,
    trangThai       NVARCHAR(30)   NOT NULL CONSTRAINT DF_HoaDon_trangThai DEFAULT (N'Chưa thanh toán'),
    CONSTRAINT FK_HoaDon_PhienSuDung FOREIGN KEY (maPhien) REFERENCES dbo.PhienSuDung(maPhien),
    CONSTRAINT FK_HoaDon_Voucher FOREIGN KEY (maVoucher) REFERENCES dbo.VoucherKhuyenMai(maVoucher)
);
GO

IF OBJECT_ID(N'dbo.DonHangFB', N'U') IS NULL
CREATE TABLE dbo.DonHangFB (
    maDon           VARCHAR(20)    NOT NULL PRIMARY KEY,
    maPhien         VARCHAR(20)    NULL,
    maHoaDon        VARCHAR(20)    NULL,
    tongTien        DECIMAL(14,2)  NOT NULL CONSTRAINT DF_DonHangFB_tongTien DEFAULT (0),
    trangThai       NVARCHAR(30)   NOT NULL CONSTRAINT DF_DonHangFB_trangThai DEFAULT (N'Mới'),
    ngayTao         DATETIME2(0)   NOT NULL CONSTRAINT DF_DonHangFB_ngayTao DEFAULT (SYSDATETIME()),
    CONSTRAINT FK_DonHangFB_PhienSuDung FOREIGN KEY (maPhien) REFERENCES dbo.PhienSuDung(maPhien),
    CONSTRAINT FK_DonHangFB_HoaDon FOREIGN KEY (maHoaDon) REFERENCES dbo.HoaDon(maHoaDon)
);
GO

IF OBJECT_ID(N'dbo.ChiTietDonHang', N'U') IS NULL
CREATE TABLE dbo.ChiTietDonHang (
    maDon               VARCHAR(20)    NOT NULL,
    maMon               VARCHAR(20)    NOT NULL,
    soLuong             INT            NOT NULL,
    donGiaTaiDiemMua    DECIMAL(12,2)  NOT NULL,
    ghiChu              NVARCHAR(300)  NULL,
    thanhTien           DECIMAL(14,2)  NOT NULL,
    CONSTRAINT PK_ChiTietDonHang PRIMARY KEY (maDon, maMon),
    CONSTRAINT CK_ChiTietDonHang_soLuong CHECK (soLuong > 0),
    CONSTRAINT FK_ChiTietDonHang_DonHang FOREIGN KEY (maDon) REFERENCES dbo.DonHangFB(maDon),
    CONSTRAINT FK_ChiTietDonHang_Menu FOREIGN KEY (maMon) REFERENCES dbo.MenuFB(maMon)
);
GO

IF OBJECT_ID(N'dbo.PhieuNhap', N'U') IS NULL
CREATE TABLE dbo.PhieuNhap (
    maPhieuNhap    VARCHAR(20)    NOT NULL PRIMARY KEY,
    maNCC          VARCHAR(20)    NOT NULL,
    maNV           VARCHAR(20)    NULL,
    ngayNhap       DATETIME2(0)   NOT NULL CONSTRAINT DF_PhieuNhap_ngayNhap DEFAULT (SYSDATETIME()),
    tongTien       DECIMAL(14,2)  NOT NULL CONSTRAINT DF_PhieuNhap_tongTien DEFAULT (0),
    CONSTRAINT FK_PhieuNhap_NhaCungCap FOREIGN KEY (maNCC) REFERENCES dbo.NhaCungCap(maNCC),
    CONSTRAINT FK_PhieuNhap_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV)
);
GO

IF OBJECT_ID(N'dbo.ChiTietPhieuNhap', N'U') IS NULL
CREATE TABLE dbo.ChiTietPhieuNhap (
    maPhieuNhap    VARCHAR(20)    NOT NULL,
    maNL           VARCHAR(20)    NOT NULL,
    soLuong        DECIMAL(12,3)  NOT NULL,
    donGiaNhap     DECIMAL(12,2)  NOT NULL,
    CONSTRAINT PK_ChiTietPhieuNhap PRIMARY KEY (maPhieuNhap, maNL),
    CONSTRAINT CK_ChiTietPhieuNhap_soLuong CHECK (soLuong > 0),
    CONSTRAINT FK_ChiTietPhieuNhap_PhieuNhap FOREIGN KEY (maPhieuNhap) REFERENCES dbo.PhieuNhap(maPhieuNhap),
    CONSTRAINT FK_ChiTietPhieuNhap_NguyenLieu FOREIGN KEY (maNL) REFERENCES dbo.NguyenLieu(maNL)
);
GO

IF OBJECT_ID(N'dbo.DinhMuc', N'U') IS NULL
CREATE TABLE dbo.DinhMuc (
    maMon              VARCHAR(20)    NOT NULL,
    maNL               VARCHAR(20)    NOT NULL,
    soLuongTieuHao     DECIMAL(12,3)  NOT NULL,
    CONSTRAINT PK_DinhMuc PRIMARY KEY (maMon, maNL),
    CONSTRAINT CK_DinhMuc_soLuong CHECK (soLuongTieuHao > 0),
    CONSTRAINT FK_DinhMuc_Menu FOREIGN KEY (maMon) REFERENCES dbo.MenuFB(maMon),
    CONSTRAINT FK_DinhMuc_NguyenLieu FOREIGN KEY (maNL) REFERENCES dbo.NguyenLieu(maNL)
);
GO

IF OBJECT_ID(N'dbo.PhanCa', N'U') IS NULL
CREATE TABLE dbo.PhanCa (
    maPhanCa         VARCHAR(20)    NOT NULL PRIMARY KEY,
    maNV             VARCHAR(20)    NOT NULL,
    maCa             VARCHAR(20)    NOT NULL,
    ngayLam          DATE           NOT NULL,
    ghiChu           NVARCHAR(300)  NULL,
    gioCheckIn       DATETIME2(0)   NULL,
    gioCheckOut      DATETIME2(0)   NULL,
    gioChotCa        DATETIME2(0)   NULL,
    soGioThucTe      DECIMAL(6,2)   NULL,
    CONSTRAINT FK_PhanCa_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV),
    CONSTRAINT FK_PhanCa_CaTruc FOREIGN KEY (maCa) REFERENCES dbo.CaTruc(maCa)
);
GO

IF OBJECT_ID(N'dbo.BangLuong', N'U') IS NULL
CREATE TABLE dbo.BangLuong (
    maBL           VARCHAR(20)    NOT NULL PRIMARY KEY,
    maNV           VARCHAR(20)    NOT NULL,
    thang          TINYINT        NOT NULL,
    nam            SMALLINT       NOT NULL,
    tongGioLam     DECIMAL(8,2)   NOT NULL CONSTRAINT DF_BangLuong_gio DEFAULT (0),
    tongThuong     DECIMAL(12,2)  NOT NULL CONSTRAINT DF_BangLuong_thuong DEFAULT (0),
    tongPhat       DECIMAL(12,2)  NOT NULL CONSTRAINT DF_BangLuong_phat DEFAULT (0),
    tongPhucLoi    DECIMAL(12,2)  NOT NULL CONSTRAINT DF_BangLuong_phucLoi DEFAULT (0),
    luongGio       DECIMAL(12,2)  NOT NULL,
    tongLuong      DECIMAL(14,2)  NOT NULL,
    CONSTRAINT UQ_BangLuong_NhanVien_Thang UNIQUE (maNV, thang, nam),
    CONSTRAINT CK_BangLuong_thang CHECK (thang BETWEEN 1 AND 12),
    CONSTRAINT FK_BangLuong_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV)
);
GO

IF OBJECT_ID(N'dbo.LichHenMay', N'U') IS NULL
CREATE TABLE dbo.LichHenMay (
    maLichHen       VARCHAR(20)    NOT NULL PRIMARY KEY,
    maMay           VARCHAR(20)    NOT NULL,
    maHV            VARCHAR(20)    NULL,
    thoiGianDat     DATETIME2(0)   NOT NULL,
    loaiHinh        NVARCHAR(60)   NULL,
    thongSo         NVARCHAR(300)  NULL,
    ngayLapDat      DATETIME2(0)   NOT NULL CONSTRAINT DF_LichHen_ngayLap DEFAULT (SYSDATETIME()),
    trangThai       NVARCHAR(30)   NOT NULL CONSTRAINT DF_LichHen_trangThai DEFAULT (N'Đã đặt'),
    CONSTRAINT FK_LichHen_MayTram FOREIGN KEY (maMay) REFERENCES dbo.MayTram(maMay),
    CONSTRAINT FK_LichHen_HoiVien FOREIGN KEY (maHV) REFERENCES dbo.HoiVien(maHV)
);
GO

IF OBJECT_ID(N'dbo.LichSuGiaoDich', N'U') IS NULL
CREATE TABLE dbo.LichSuGiaoDich (
    maGD           VARCHAR(20)    NOT NULL PRIMARY KEY,
    maHV           VARCHAR(20)    NULL,
    maNV           VARCHAR(20)    NULL,
    maCa           VARCHAR(20)    NULL,
    maHoaDon       VARCHAR(20)    NULL,
    loaiGD         NVARCHAR(60)   NOT NULL,
    soTien         DECIMAL(14,2)  NOT NULL,
    phuongThuc     NVARCHAR(30)   NULL,
    thoiGian       DATETIME2(0)   NOT NULL CONSTRAINT DF_LichSuGiaoDich_thoiGian DEFAULT (SYSDATETIME()),
    noiDung        NVARCHAR(300)  NULL,
    CONSTRAINT FK_LichSuGiaoDich_HoiVien FOREIGN KEY (maHV) REFERENCES dbo.HoiVien(maHV),
    CONSTRAINT FK_LichSuGiaoDich_NhanVien FOREIGN KEY (maNV) REFERENCES dbo.NhanVien(maNV),
    CONSTRAINT FK_LichSuGiaoDich_CaTruc FOREIGN KEY (maCa) REFERENCES dbo.CaTruc(maCa),
    CONSTRAINT FK_LichSuGiaoDich_HoaDon FOREIGN KEY (maHoaDon) REFERENCES dbo.HoaDon(maHoaDon)
);
GO

IF OBJECT_ID(N'dbo.NhatKyHeThong', N'U') IS NULL
CREATE TABLE dbo.NhatKyHeThong (
    maLog          VARCHAR(20)    NOT NULL PRIMARY KEY,
    maTK           VARCHAR(20)    NULL,
    hanhDong       NVARCHAR(200)  NOT NULL,
    thoiGian       DATETIME2(0)   NOT NULL CONSTRAINT DF_NhatKy_thoiGian DEFAULT (SYSDATETIME()),
    ipThucHien     VARCHAR(45)    NULL,
    CONSTRAINT FK_NhatKyHeThong_TaiKhoan FOREIGN KEY (maTK) REFERENCES dbo.TaiKhoanQuanTri(maTK)
);
GO

