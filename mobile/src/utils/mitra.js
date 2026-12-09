// Util murni data mitra (SetaraSehat & JejakNusantara) dari layanan integrasi.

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

// Skor kesiapan SetaraSehat -> 0..100 (menerima skala 0..1 maupun 0..100).
export function persenKesiapan(skor) {
  if (skor == null || !Number.isFinite(Number(skor))) return null;
  const n = Number(skor);
  return Math.round(Math.max(0, Math.min(100, n <= 1 ? n * 100 : n)));
}

// Petunjuk arah Google Maps (aplikasi Maps terbuka bila terpasang).
export function urlRuteMaps(tujuan, asal) {
  const p = [`api=1`, `destination=${tujuan.lat},${tujuan.lon}`, 'travelmode=driving'];
  if (asal) p.splice(1, 0, `origin=${asal.lat},${asal.lon}`);
  return `https://www.google.com/maps/dir/?${p.join('&')}`;
}

// Cuplikan cerita: potong di batas kata.
export function cuplikan(teks, maks = 140) {
  const s = String(teks || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maks) return s;
  const potong = s.slice(0, maks);
  return `${potong.slice(0, Math.max(potong.lastIndexOf(' '), maks * 0.6)).trim()}…`;
}

// Isi cerita JejakNusantara (nama field mentah dari mitra bisa berbeda).
export function teksCerita(cerita) {
  if (!cerita) return '';
  return cerita.narrative || cerita.content || cerita.body || cerita.summary || cerita.description || '';
}
