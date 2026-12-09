import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import * as Location from 'expo-location';
import { jarakMeter } from '../utils/geo';
import { namaTempat } from '../utils/lokasi';
import { PUSAT_BANDUNG, cariNama, labelCocokKueri } from '../utils/mitra';

const JEDA_CARI_MS = 300;
const MAKS_HASIL = 6;
const RADIUS_CARI_M = 30000; // hasil geocode lebih jauh dari ini dari pusat kota dianggap bukan Bandung

// Pencarian jalan/faskes/wisata untuk Peta dan PilihLokasi.
// `lokal` = { faskes, wisata } yang sudah dimuat (dicocokkan tanpa request); jalan/tempat lewat geocode (>= 3 huruf).
// Back Android menutup pencarian selama aktif.
export default function useCariTempat(lokal) {
  const [aktif, setAktif] = useState(false);
  const [kueri, setKueri] = useState('');
  const [hasil, setHasil] = useState(null); // { lokal, geo, memuatGeo, galatGeo }
  const refJeda = useRef(null);
  const refNomor = useRef(0); // hasil dari ketikan lama diabaikan
  const refLokal = useRef(lokal);
  refLokal.current = lokal;

  useEffect(() => () => clearTimeout(refJeda.current), []);

  const tutup = useCallback(() => {
    clearTimeout(refJeda.current);
    refNomor.current += 1;
    Keyboard.dismiss();
    setAktif(false);
    setKueri('');
    setHasil(null);
  }, []);

  useEffect(() => {
    if (!aktif) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      tutup();
      return true;
    });
    return () => sub.remove();
  }, [aktif, tutup]);

  async function cari(q, nomor) {
    const { faskes, wisata } = refLokal.current;
    const daftar = [
      ...(faskes || []).map((x) => ({ tipe: 'faskes', id: `faskes-${x.id}`, nama: x.nama, lat: x.lat, lon: x.lon, tempat: x })),
      ...(wisata || []).map((x) => ({ tipe: 'wisata', id: `wisata-${x.id}`, nama: x.nama, lat: x.lat, lon: x.lon, tempat: x })),
    ];
    const cocok = cariNama(daftar, q, MAKS_HASIL);
    const pakaiGeo = q.length >= 3;
    setHasil({ lokal: cocok, geo: [], memuatGeo: pakaiGeo, galatGeo: false });
    if (!pakaiGeo) return;
    let geo = [];
    let galatGeo = false;
    try {
      const titik = (await Location.geocodeAsync(`${q}, Bandung`))
        .map((g) => ({ lat: g.latitude, lon: g.longitude }))
        .filter((g) => jarakMeter(g, PUSAT_BANDUNG) <= RADIUS_CARI_M)
        .slice(0, 3);
      const label = await Promise.all(titik.map((g) => namaTempat(g)));
      const sudah = new Set();
      // Geocoder Android selalu menjawab, juga untuk kueri ngawur: buang yang labelnya tak memuat kata kueri.
      geo = titik
        .map((g, i) => ({ tipe: 'lokasi', id: `lokasi-${i}`, nama: label[i], ...g }))
        .filter((g) => g.nama && labelCocokKueri(g.nama, q) && !sudah.has(g.nama) && sudah.add(g.nama));
    } catch {
      galatGeo = true; // Geocoder tidak tersedia / tanpa jaringan: pesan halus saja
    }
    if (nomor !== refNomor.current) return;
    setHasil({ lokal: cocok, geo, memuatGeo: false, galatGeo });
  }

  function ubahKueri(q) {
    setKueri(q);
    clearTimeout(refJeda.current);
    const nomor = ++refNomor.current;
    if (!q.trim()) {
      setHasil(null);
      return;
    }
    refJeda.current = setTimeout(() => cari(q.trim(), nomor), JEDA_CARI_MS);
  }

  // Maks 6 baris; sisakan hingga 2 baris untuk jalan/tempat dari geocode.
  const baris = hasil
    ? [...hasil.lokal.slice(0, MAKS_HASIL - Math.min(hasil.geo.length, 2)), ...hasil.geo].slice(0, MAKS_HASIL)
    : [];
  const status = !hasil
    ? null
    : hasil.memuatGeo
      ? 'Mencari jalan dan tempat…'
      : baris.length
        ? hasil.galatGeo
          ? 'Pencarian jalan sedang tidak tersedia.'
          : null
        : hasil.galatGeo
          ? 'Pencarian jalan sedang tidak tersedia. Coba lagi sebentar lagi.'
          : kueri.trim().length < 3
            ? 'Ketik minimal 3 huruf untuk mencari jalan.'
            : 'Tidak ditemukan di Bandung';

  return { aktif, buka: () => setAktif(true), tutup, kueri, ubahKueri, baris, status, adaHasil: !!hasil };
}
