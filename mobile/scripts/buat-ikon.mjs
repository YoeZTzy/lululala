// Hasilkan ikon & splash dari src/assets/svg/logo-tanda.svg. Sekali jalan, tanpa dependensi permanen:
// renderer diambil lewat npx (@resvg/resvg-js-cli), font dari @expo-google-fonts/plus-jakarta-sans.
//   cd mobile && node scripts/buat-ikon.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASET = join(AKAR, 'assets');
const FONT = join(
  AKAR,
  'node_modules/@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf'
);
const RESVG = '@resvg/resvg-js-cli@2.6.2-beta.1';
const BIRU_TUA = '#0C447C';

// Isi <svg> logo (viewBox 0 0 64 64) tanpa pembungkusnya.
const tanda = readFileSync(join(AKAR, 'src/assets/svg/logo-tanda.svg'), 'utf8');
const isiTanda = tanda.slice(tanda.indexOf('>') + 1, tanda.lastIndexOf('</svg>'));
// Hanya goresan jalan + titik (tanpa kotak bergradien), untuk ikon adaptif di atas latar biru.
const goresan = (tanda.match(/<path id="Vector_[2-5]"[^>]*\/>/g) || []).join('\n');
if (!goresan) throw new Error('logo-tanda.svg berubah: path Vector_2..5 tidak ditemukan');

const kanvas = (w, h, isi) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${isi}</svg>`;
// Letakkan konten ber-viewBox 64 di kotak (x, y, sisi).
const di = (x, y, sisi, isi) =>
  `<svg x="${x}" y="${y}" width="${sisi}" height="${sisi}" viewBox="0 0 64 64" fill="none">${isi}</svg>`;
// Safe zone ikon adaptif Android: lingkaran 66% tengah. Ujung jalan & titik berjarak ~35 dari pusat viewBox 64,
// jadi kotak 64 diskalakan 56% agar keduanya tetap di dalam lingkaran itu (tidak terpotong mask).
const SAFE = 1024 * 0.56;
const tengah = (sisi) => (1024 - sisi) / 2;

const BERKAS = {
  // iOS/umum: tanda penuh tanpa sudut membulat (sistem yang memotong sudut).
  'icon.png': kanvas(
    1024,
    1024,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#378ADD"/><stop offset="1" stop-color="${BIRU_TUA}"/></linearGradient></defs>
     <rect width="1024" height="1024" fill="url(#g)"/>${di(0, 0, 1024, goresan)}`
  ),
  'android-icon-foreground.png': kanvas(1024, 1024, di(tengah(SAFE), tengah(SAFE), SAFE, goresan)),
  'android-icon-background.png': kanvas(1024, 1024, `<rect width="1024" height="1024" fill="${BIRU_TUA}"/>`),
  // Monokrom: hanya alfa yang dipakai launcher; jalan + titik putih polos.
  'android-icon-monochrome.png': kanvas(
    1024,
    1024,
    di(
      tengah(SAFE),
      tengah(SAFE),
      SAFE,
      `<path d="M14 54C14 40 26 38 32 34C38 30 48 28 48 16" stroke-width="9" stroke-linecap="round" stroke="white"/>
       <circle cx="48" cy="14" r="7.5" fill="white"/>`
    )
  ),
  // Splash: tanda + "Lululala" putih di latar transparan (backgroundColor #0C447C di app.json).
  // Isi dijaga dalam lingkaran tengah 2/3 agar tidak terpotong splash Android 12+.
  'splash-icon.png': kanvas(
    1024,
    1024,
    `${di(tengah(240), 300, 240, isiTanda)}
     <text x="512" y="680" text-anchor="middle" font-family="Plus Jakarta Sans" font-weight="800" font-size="96"
       letter-spacing="-2" fill="white">Lululala</text>`
  ),
  'favicon.png': kanvas(48, 48, di(0, 0, 48, isiTanda)),
};

const tmp = mkdtempSync(join(tmpdir(), 'ikon-'));
try {
  for (const [nama, svg] of Object.entries(BERKAS)) {
    const masuk = join(tmp, nama.replace('.png', '.svg'));
    writeFileSync(masuk, svg);
    execFileSync(
      'npx',
      ['--yes', RESVG, '--no-system-font', '--font-file', JSON.stringify(FONT), JSON.stringify(masuk), JSON.stringify(join(ASET, nama))],
      { stdio: 'inherit', shell: true }
    );
    console.log(`ok  assets/${nama}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
