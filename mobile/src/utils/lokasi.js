import * as Location from 'expo-location';

// Minta izin lalu ambil posisi sekarang. Melempar Error berpesan ramah bila gagal.
export async function posisiSaya() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new Error('Izin lokasi ditolak. Aktifkan di pengaturan HP untuk memakai lokasimu.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { lat: pos.coords.latitude, lon: pos.coords.longitude, akurasi: pos.coords.accuracy };
}

// Nama tempat singkat dari koordinat, mis. "Jl. Ganesha · Coblong". Null bila tidak tersedia.
export async function namaTempat({ lat, lon }) {
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon });
    if (!a) return null;
    const jalan = a.street || a.name;
    const daerah = a.district || a.subregion || a.city;
    return [jalan, daerah].filter(Boolean).join(' · ') || null;
  } catch {
    return null;
  }
}

const BATAS_GPS_MS = 5000;

// Posisi untuk data mitra: lokasi terakhir (<= 5 menit) dulu, lalu GPS dibatasi 5 detik.
// Null bila izin ditolak atau GPS tidak menjawab; data tetap dimuat tanpa risiko/jarak.
async function posisiCepat() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const terakhir = await Location.getLastKnownPositionAsync({ maxAge: 300000 });
    let pos = terakhir;
    if (!pos) {
      let jeda;
      const batas = new Promise((selesai) => {
        jeda = setTimeout(() => selesai(null), BATAS_GPS_MS);
      });
      pos = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
        batas,
      ]);
      clearTimeout(jeda);
    }
    return pos ? { lat: pos.coords.latitude, lon: pos.coords.longitude } : null;
  } catch {
    return null;
  }
}

// Ambil lokasi (boleh gagal), lalu `ambil(saya)`. Hasil: { hasil, saya } dengan saya null bila tanpa lokasi.
export async function muatDenganLokasi(ambil) {
  const saya = await posisiCepat();
  return { hasil: await ambil(saya), saya };
}
