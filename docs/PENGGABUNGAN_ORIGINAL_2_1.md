# Penggabungan original 2.1 dan folder tujuan

Sumber: `pare-hurip-2.1 (original 2.1)`.
Tujuan: `pare-hurip-2.1`.

Hasil perbandingan: 24 berkas berbeda, tidak ada berkas yang hanya ada pada sumber, dan 10 berkas tambahan pada tujuan. Modul KSA, prediksi, autentikasi, akun admin, peta, dan aset sama pada kedua folder sehingga tidak perlu ditimpa.

## Hasil gabungan

- Panel Validasi Tahunan kembali terhubung ke halaman Data Luas Tanam. Komponen, CSS, API, dan migrasi validasi tahunan tujuan dipertahankan utuh. Pemeriksaan Median–MAD, YoY, kelengkapan 12 bulan, konfirmasi anomali, dan pemeriksaan ulang setelah edit tetap tersedia.
- Sesuai pilihan pengguna, perhitungan dashboard admin dan publik tetap mengikuti tujuan: rekap bulan terbaru atau bulan tertentu, tanpa penjumlahan antarbulan. Tren tahunan tetap tersedia. Validasi tahunan berjalan terpisah dan tidak mengikuti filter daftar.
- Persentase luas per kecamatan dari sumber kembali tersedia dalam tabel publik dan unduhan CSV, memakai total bulan yang dipilih.
- Nama pelapor, impor/ekspor Excel, pengisian otomatis nama kecamatan, pembatasan periode mendatang, dan validasi formulir tujuan dipertahankan. Template asal dengan kolom Kecamatan tetap bisa dibaca, begitu juga template tujuan dengan Nama Pelapor.
- Pesan kesalahan migrasi umum mengikuti sumber, sementara pesan khusus migrasi nama pelapor tujuan tetap ada.
- Format desimal titik tujuan dipertahankan. Konfigurasi lokal, kredensial, bootstrap admin, .git, node_modules, dan keluaran build tidak ditimpa.
- Panduan tujuan tetap dipertahankan karena mencakup fitur nama pelapor dan batas periode. Dokumen ini melengkapi fitur validasi tahunan dan persentase hasil gabungan.

## Database

Penggabungan ini tidak menjalankan SQL pada Supabase. Gunakan migrasi yang sudah ada sesuai urutan panduan tujuan: 001_luas_tanam.sql, 002_luas_tanam_public.sql, 003_luas_tanam_validation_ack.sql, 003_nama_pelapor.sql, dan 004_import_nama_pelapor.sql. Migrasi validasi tahunan diperlukan agar konfirmasi anomali dapat disimpan. Kedua migrasi bernomor 003 memiliki nama dan tujuan berbeda; jangan saling menggantikan.

## Pemeriksaan

Jalankan `npm test`, `npm run typecheck`, `npm run lint`, dan `npm run build`. Pengujian tambahan mencakup rekap bulan terbaru, kompatibilitas template, persentase CSV, dan interaksi validasi tahunan bersama edit nama pelapor. Pengujian lokal memakai data tiruan dan database PGlite; koneksi Supabase nyata perlu diuji dengan konfigurasi lingkungan pengguna.
Hasil verifikasi penggabungan: 45/45 tes lulus; TypeScript lulus; lint lulus; build produksi lulus. Pengujian memakai database PGlite dan data tiruan, bukan Supabase produksi.
