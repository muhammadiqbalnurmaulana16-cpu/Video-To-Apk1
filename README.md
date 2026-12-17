# Video APK Maker Backend

Backend Node.js untuk menerima nama aplikasi, package name, ikon, dan satu video lalu membangun APK Android WebView menggunakan Gradle.

## Penting
- Server harus menjalankan Docker image yang berisi Android SDK, Java, dan Gradle. Dockerfile ini memakai `mingc/android-build-box:latest`.
- Build APK memerlukan RAM dan ruang disk yang cukup. Video dibatasi 300 MB secara default.
- APK yang dibuat adalah **debug APK** untuk pengujian/pemasangan manual, bukan APK release Play Store.
- Endpoint ini belum memiliki autentikasi, antrean build, atau pembatasan pengguna. Jangan publikasikan ke internet terbuka tanpa menambahkan proteksi.
- Periksa lisensi dan keamanan image Docker sebelum deployment produksi.

## Jalankan dengan Docker
```bash
docker build -t video-apk-builder .
docker run --rm -p 3000:3000 -e MAX_VIDEO_MB=300 video-apk-builder
```

Cek:
```bash
curl http://localhost:3000/health
```

## Sambungkan ke HTML Maker
Pada kolom **Build server API**, masukkan:
`https://DOMAIN-SERVER-KAMU/api/build-apk`

Backend menerima `multipart/form-data` dengan field:
- `appName`
- `packageName`
- `icon` (PNG/JPG/WebP)
- `video` (video)

Jika berhasil, endpoint mengembalikan file APK secara langsung.

## Catatan kompatibilitas
- Template menggunakan Android Gradle Plugin 8.6.1, compileSdk 35, minSdk 23.
- Pastikan image build memiliki Android SDK Platform 35 dan Build Tools yang sesuai.
- Pemutar memakai kontrol video bawaan Android WebView.
- Nama aplikasi dan ikon diatur pada APK; judul di dalam layar player masih dapat disesuaikan pada template `index.html`.
