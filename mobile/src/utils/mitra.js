// Util murni data mitra (SetaraSehat & JejakNusantara) dari layanan integrasi.
import { jarakMeter } from './geo.js';

// Pusat pemantauan jalan Lululala (Kota Bandung) dan radius cakupannya.
export const PUSAT_BANDUNG = { lat: -6.9175, lon: 107.6191 };
export const RADIUS_CAKUPAN_KM = 15;
const UMUR_CACHE_BANNER_MENIT = 10;

const JENIS_FASKES = { puskesmas: 'Puskesmas', klinik: 'Klinik', rsud: 'RSUD', apotek: 'Apotek', rumah_sakit: 'Rumah sakit' };

export function labelJenisFaskes(jenis) {
  if (!jenis) return 'Faskes';
  return JENIS_FASKES[jenis] || jenis.charAt(0).toUpperCase() + jenis.slice(1).replace(/_/g, ' ');
}

// Faskes yang dibangun hanya dari data kesiapan punya lat/lon 0.0: anggap tanpa koordinat.
export function punyaKoordinat(x) {
  return Boolean(x) && Number.isFinite(x.lat) && Number.isFinite(x.lon) && !(x.lat === 0 && x.lon === 0);
}

// Destinasi yang koordinatnya belum ada (daftar JejakNusantara tidak membawa koordinat), paling banyak `maks`.
export function pilihTanpaKoordinat(items, maks = 5) {
  return (items || []).filter((d) => !punyaKoordinat(d)).slice(0, maks);
}

// Jalankan `kerja` untuk tiap item dengan paling banyak `paralel` sekaligus.
export async function jalankanTerbatas(items, paralel, kerja) {
  let i = 0;
  const pekerja = Array.from({ length: Math.min(paralel, items.length) }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await kerja(item);
    }
  });
  await Promise.all(pekerja);
}

// Lengkapi koordinat destinasi lewat `ambil(item)` -> {lat, lon}. Hasil disimpan di `cache` (Map id -> {lat, lon})
// agar peta yang digeser/dibuka ulang tidak meminta detail yang sama lagi.
export async function lengkapiKoordinat(items, ambil, { cache = new Map(), maks = 5, paralel = 2 } = {}) {
  const dariCache = (items || []).map((d) => (!punyaKoordinat(d) && cache.has(d.id) ? { ...d, ...cache.get(d.id) } : d));
  await jalankanTerbatas(pilihTanpaKoordinat(dariCache, maks), paralel, async (d) => {
    try {
      const x = await ambil(d);
      if (punyaKoordinat(x)) cache.set(d.id, { lat: x.lat, lon: x.lon });
    } catch {
      // Satu destinasi gagal tidak menggagalkan yang lain.
    }
  });
  return dariCache.map((d) => (!punyaKoordinat(d) && cache.has(d.id) ? { ...d, ...cache.get(d.id) } : d));
}

// Skor kesiapan SetaraSehat (skala 0..100) -> bilangan bulat 0..100.
export function persenKesiapan(skor) {
  if (skor == null || !Number.isFinite(Number(skor))) return null;
  return Math.round(Math.max(0, Math.min(100, Number(skor))));
}

// Faskes jauh di kabupaten (mis. Pangalengan, Ciwidey) berada di luar jalan yang dipantau Lululala.
export function diLuarCakupan(x) {
  return punyaKoordinat(x) && jarakMeter(PUSAT_BANDUNG, x) > RADIUS_CAKUPAN_KM * 1000;
}

// Teks pengganti saat route_risk null (layanan integrasi hanya menilai `risk_limit` faskes terdekat).
export function ketRisikoKosong(x) {
  return diLuarCakupan(x) ? 'Di luar cakupan pemantauan jalan Kota Bandung' : 'Risiko perjalanan dinilai saat dibuka';
}

// BannerSumber hanya muncul bila data benar-benar tidak segar: fallback, atau cache lebih tua dari 10 menit.
// `hasil` = keluaran ApiService ({ data, fromCache, cachedAt }); fromCache = simpanan offline di HP.
export function sumberPerluDitandai(hasil, sekarang = new Date()) {
  const d = hasil?.data;
  if (!d) return false;
  if (d.source_status === 'fallback') return true;
  const cachedAt = hasil.fromCache ? hasil.cachedAt : d.source_status === 'cached' ? d.cached_at : null;
  if (!cachedAt) return false;
  const umur = (sekarang - new Date(cachedAt)) / 60000;
  return Number.isFinite(umur) && umur > UMUR_CACHE_BANNER_MENIT;
}

// Petunjuk arah Google Maps (aplikasi Maps terbuka bila terpasang).
export function urlRuteMaps(tujuan, asal) {
  const p = [`api=1`, `destination=${tujuan.lat},${tujuan.lon}`, 'travelmode=driving'];
  if (asal) p.splice(1, 0, `origin=${asal.lat},${asal.lon}`);
  return `https://www.google.com/maps/dir/?${p.join('&')}`;
}

const polos = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

// Cocokkan kueri ke `nama` tiap entri (tanpa beda huruf besar/aksen). Urutan: awal nama, awal kata, di tengah.
export function cariNama(daftar, kueri, maks = 6) {
  const k = polos(kueri);
  if (!k) return [];
  const peringkat = (nama) => {
    const n = polos(nama);
    if (n.startsWith(k)) return 0;
    if (n.includes(` ${k}`)) return 1;
    return n.includes(k) ? 2 : -1;
  };
  return daftar
    .map((x) => [peringkat(x.nama), x])
    .filter(([p]) => p >= 0)
    .sort((a, b) => a[0] - b[0])
    .slice(0, maks)
    .map(([, x]) => x);
}

// Label hasil geocode dianggap relevan bila memuat salah satu kata kueri yang >= 3 huruf.
export function labelCocokKueri(label, kueri) {
  const l = polos(label);
  return polos(kueri)
    .split(/[^a-z0-9]+/)
    .some((k) => k.length >= 3 && l.includes(k));
}

// Cuplikan cerita: potong di batas kata.
export function cuplikan(teks, maks = 140) {
  const s = String(teks || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maks) return s;
  const potong = s.slice(0, maks);
  return `${potong.slice(0, Math.max(potong.lastIndexOf(' '), maks * 0.6)).trim()}…`;
}
