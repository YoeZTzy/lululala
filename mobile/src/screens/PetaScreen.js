import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import * as Haptics from 'expo-haptics';
import { ChevronRight, Cross, Landmark, Navigation, Search } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Chip,
  DAFTAR_JENIS,
  GalatBagian,
  JENIS,
  KeadaanError,
  KeadaanKosong,
  Penanda,
  PenandaLaporan,
  PenandaLokasiSaya,
  PenandaTempat,
  Skeleton,
} from '../components';
import BilahStatus from '../components/BilahStatus';
import KartuLaporan from '../components/KartuLaporan';
import KartuRingkasTitik from '../components/KartuRingkasTitik';
import TombolBulat from '../components/TombolBulat';
import { useAuth } from '../context/AuthContext';
import ApiService from '../services/ApiService';
import { colors, radius, t } from '../theme';
import { BANDUNG, bboxDariRegion, formatJarak, jarakMeter } from '../utils/geo';
import { posisiSaya } from '../utils/lokasi';
import { labelJenisFaskes, lengkapiKoordinat, punyaKoordinat } from '../utils/mitra';
import { opasitasPenanda, statusPenanda, ukuranPenanda } from '../utils/penanda';

// Gateway membatasi 10 permintaan/detik; tiap muat = 2 permintaan (hazards + reports).
const JEDA_MUAT_MS = 600;
// Laporan sejenis dalam radius ini bergabung ke titik rawan yang sama (aturan backend).
const RADIUS_KLASTER_M = 300;
// Koordinat destinasi dari detail JejakNusantara, disimpan selama aplikasi hidup.
const KOORDINAT_DESTINASI = new Map();

// Kartu bawah untuk faskes/destinasi terpilih di lapisan mitra.
function KartuTempat({ jenis, tempat, jarak, onPress }) {
  const sub =
    jenis === 'faskes'
      ? [labelJenisFaskes(tempat.jenis), tempat.district, tempat.readiness_status].filter(Boolean).join(' · ')
      : [tempat.kategori, tempat.region].filter(Boolean).join(' · ');
  return (
    <Pressable onPress={onPress} style={[styles.kartuKosong, styles.kartuTempat]} accessibilityRole="button">
      <PenandaTempat jenis={jenis} ukuran={42} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={t('extrabold', 15, colors.teks.utama)} numberOfLines={1}>
          {tempat.nama}
        </Text>
        <Text style={t('medium', 12, colors.teks.sekunder)} numberOfLines={1}>
          {[sub, jarak != null ? `${formatJarak(jarak)} darimu` : null].filter(Boolean).join(' · ')}
        </Text>
        <Text style={t('bold', 12, colors.brand.biru)}>Lihat risiko perjalanan</Text>
      </View>
      <ChevronRight size={18} color={colors.teks.samar} strokeWidth={2} />
    </Pressable>
  );
}

export default function PetaScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { token } = useAuth();
  const refPeta = useRef(null);
  const refJeda = useRef(null);
  const refRegion = useRef(BANDUNG);
  const refPermintaan = useRef(null);
  const refToast = useRef(null);

  const [titik, setTitik] = useState([]);
  const [laporan, setLaporan] = useState([]); // laporan aktif yang belum tergabung ke titik rawan
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState(null);
  const [filter, setFilter] = useState(null); // null = Semua
  const [terpilih, setTerpilih] = useState(null); // { jenis: 'titik' | 'laporan', id }
  const [saya, setSaya] = useState(null);
  const [pesanLokasi, setPesanLokasi] = useState('');
  const [mengirim, setMengirim] = useState(null);
  const [pesanKartu, setPesanKartu] = useState('');
  const [toast, setToast] = useState('');
  const [lapisan, setLapisan] = useState({ faskes: false, wisata: false });
  const [faskes, setFaskes] = useState(null); // null = belum dimuat
  const [wisata, setWisata] = useState(null);
  const [galatMitra, setGalatMitra] = useState(null);

  // Permintaan lama dibatalkan dan hasilnya diabaikan, agar peta tidak berkedip ke data area sebelumnya.
  const muat = useCallback(
    async (region) => {
      refPermintaan.current?.abort();
      const ac = new AbortController();
      refPermintaan.current = ac;
      const bbox = bboxDariRegion(region);
      const [h, l] = await Promise.allSettled([
        ApiService.getHazards(bbox, { signal: ac.signal }),
        ApiService.getReports(token, bbox, { signal: ac.signal }),
      ]);
      if (ac.signal.aborted) return null;
      const hasil = { titik: [], laporan: [] };
      if (h.status === 'fulfilled') {
        hasil.titik = h.value.data?.hazards || [];
        setTitik(hasil.titik);
        setGalat(null);
      } else {
        setGalat(h.reason);
      }
      if (l.status === 'fulfilled') {
        hasil.laporan = (l.value.data?.items || []).filter((r) => r.hazard_id == null);
        setLaporan(hasil.laporan);
      }
      setMemuat(false);
      return hasil;
    },
    [token]
  );

  useEffect(() => {
    muat(BANDUNG);
    posisiSaya()
      .then(setSaya)
      .catch(() => {});
    return () => {
      clearTimeout(refJeda.current);
      clearTimeout(refToast.current);
      refPermintaan.current?.abort();
    };
  }, [muat]);

  // Dari modal "Laporan terkirim": fokus ke lokasi laporan.
  const fokus = route.params?.fokus;
  useEffect(() => {
    if (!fokus) return;
    const r = { latitude: fokus.lat, longitude: fokus.lon, latitudeDelta: 0.02, longitudeDelta: 0.02 };
    refPeta.current?.animateToRegion(r, 500);
    if (fokus.hazardId) setTerpilih({ jenis: 'titik', id: fokus.hazardId });
    muat(r).then((hasil) => {
      if (fokus.hazardId || !hasil) return;
      // Laporan baru yang belum jadi titik rawan: tampilkan kartu laporan milik sendiri di lokasi itu.
      const milik = hasil.laporan.find((x) => x.is_mine && jarakMeter(x, fokus) < 50);
      if (milik) setTerpilih({ jenis: 'laporan', id: milik.id });
    });
  }, [fokus, muat]);

  function regionBerubah(r) {
    refRegion.current = r;
    clearTimeout(refJeda.current);
    refJeda.current = setTimeout(() => muat(r), JEDA_MUAT_MS);
  }

  async function keLokasiSaya() {
    setPesanLokasi('');
    try {
      const p = await posisiSaya();
      setSaya(p);
      refPeta.current?.animateToRegion({ latitude: p.lat, longitude: p.lon, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 500);
    } catch (err) {
      setPesanLokasi(err.message);
    }
  }

  // Lapisan mitra dimuat sekali saat pertama dinyalakan (data kota kecil, tidak per bbox).
  async function muatLapisan(jenis) {
    setGalatMitra(null);
    try {
      if (jenis === 'faskes') {
        const res = await ApiService.getFaskes();
        setFaskes((res.data?.items || []).filter(punyaKoordinat));
      } else {
        const res = await ApiService.getDestinasi();
        const items = await lengkapiKoordinat(
          res.data?.items || [],
          async (d) => (await ApiService.getDestinasiDetail(d.id, { includeStory: false })).data?.destinasi,
          { cache: KOORDINAT_DESTINASI }
        );
        setWisata(items.filter(punyaKoordinat));
      }
    } catch (err) {
      setGalatMitra({ jenis, err });
    }
  }

  function alihkanLapisan(jenis) {
    const nyala = !lapisan[jenis];
    setLapisan((l) => ({ ...l, [jenis]: nyala }));
    if (nyala && !(jenis === 'faskes' ? faskes : wisata)) muatLapisan(jenis);
    if (!nyala) {
      if (terpilih?.jenis === jenis) setTerpilih(null);
      if (galatMitra?.jenis === jenis) setGalatMitra(null);
    }
  }

  function tampilkanToast(teks) {
    setToast(teks);
    clearTimeout(refToast.current);
    refToast.current = setTimeout(() => setToast(''), 3500);
  }

  function pilih(jenis, id) {
    setTerpilih({ jenis, id });
    setPesanKartu('');
  }

  async function tanggapiLaporan(lap, jenis) {
    setPesanKartu('');
    setMengirim(jenis);
    try {
      const res =
        jenis === 'konfirmasi' ? await ApiService.confirmReport(token, lap.id) : await ApiService.disputeReport(token, lap.id);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const jadiTitik = (res?.emitted_events || []).includes('TitikRawanAktif');
      const hasil = await muat(refRegion.current);
      if (jadiTitik) {
        tampilkanToast('Laporan ini kini jadi titik rawan');
        const baru = hasil?.titik.find((h) => h.incident_type === lap.incident_type && jarakMeter(h, lap) <= RADIUS_KLASTER_M);
        setTerpilih(baru ? { jenis: 'titik', id: baru.id } : null);
      } else {
        setPesanKartu(jenis === 'konfirmasi' ? 'Terima kasih, konfirmasimu tercatat.' : 'Terima kasih, tanggapanmu tercatat.');
      }
    } catch (err) {
      if (err.status === 409) setPesanKartu('Kamu sudah memberi tanggapan untuk laporan ini.');
      else if (err.status === 400) setPesanKartu('Kamu tidak bisa menanggapi laporanmu sendiri.');
      else setPesanKartu(err.message);
    } finally {
      setMengirim(null);
    }
  }

  const tampil = titik.filter((h) => !filter || h.incident_type === filter);
  const tampilLaporan = laporan.filter((r) => !filter || r.incident_type === filter);
  const laporanTerpilih = terpilih?.jenis === 'laporan' ? tampilLaporan.find((r) => r.id === terpilih.id) : null;
  const tampilFaskes = lapisan.faskes ? faskes || [] : [];
  const tampilWisata = lapisan.wisata ? wisata || [] : [];
  const tempatTerpilih =
    terpilih?.jenis === 'faskes'
      ? tampilFaskes.find((x) => x.id === terpilih.id)
      : terpilih?.jenis === 'wisata'
        ? tampilWisata.find((x) => x.id === terpilih.id)
        : null;
  const titikTerpilih =
    laporanTerpilih || tempatTerpilih
      ? null
      : (terpilih?.jenis === 'titik' && tampil.find((h) => h.id === terpilih.id)) || tampil[0];

  return (
    <View style={styles.layar}>
      <BilahStatus gaya="dark" />
      <MapView
        ref={refPeta}
        style={StyleSheet.absoluteFill}
        initialRegion={BANDUNG}
        onRegionChangeComplete={regionBerubah}
        toolbarEnabled={false}
        showsMyLocationButton={false}
        mapPadding={{ top: insets.top + 150, bottom: 200, left: 0, right: 0 }}
      >
        {tampil.map((h) => (
          <Marker
            key={h.id}
            coordinate={{ latitude: h.lat, longitude: h.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => pilih('titik', h.id)}
            accessibilityLabel={`${(JENIS[h.incident_type] || JENIS.genangan).label}, ${h.status}`}
          >
            <Penanda status={statusPenanda(h)} jenis={h.incident_type} ukuran={ukuranPenanda(h)} opasitas={opasitasPenanda(h)} />
          </Marker>
        ))}
        {tampilLaporan.map((r) => (
          <Marker
            key={`laporan-${r.id}`}
            coordinate={{ latitude: r.lat, longitude: r.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => pilih('laporan', r.id)}
            accessibilityLabel={`${(JENIS[r.incident_type] || JENIS.genangan).label}, belum terverifikasi`}
          >
            <PenandaLaporan jenis={r.incident_type} />
          </Marker>
        ))}
        {tampilFaskes.map((x) => (
          <Marker
            key={`faskes-${x.id}`}
            coordinate={{ latitude: x.lat, longitude: x.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => pilih('faskes', x.id)}
            accessibilityLabel={`Faskes ${x.nama}`}
          >
            <PenandaTempat jenis="faskes" />
          </Marker>
        ))}
        {tampilWisata.map((x) => (
          <Marker
            key={`wisata-${x.id}`}
            coordinate={{ latitude: x.lat, longitude: x.lon }}
            anchor={{ x: 0.5, y: 0.5 }}
            onPress={() => pilih('wisata', x.id)}
            accessibilityLabel={`Wisata ${x.nama}`}
          >
            <PenandaTempat jenis="wisata" />
          </Marker>
        ))}
        {saya ? (
          <Marker coordinate={{ latitude: saya.lat, longitude: saya.lon }} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel="Lokasimu">
            <PenandaLokasiSaya />
          </Marker>
        ) : null}
      </MapView>

      <View style={[styles.atas, { paddingTop: insets.top + 12 }]} pointerEvents="box-none">
        <View style={styles.cari} accessibilityRole="search" accessibilityHint="Pencarian segera hadir">
          <Search size={18} color={colors.teks.samar} strokeWidth={2} />
          <Text style={t('medium', 14, colors.teks.samar)}>Cari jalan atau tempat</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filter}>
          <Chip label="Faskes" Ikon={Cross} terpilih={lapisan.faskes} onPress={() => alihkanLapisan('faskes')} />
          <Chip label="Wisata" Ikon={Landmark} terpilih={lapisan.wisata} onPress={() => alihkanLapisan('wisata')} />
          <View style={styles.pemisahChip} />
          <Chip label="Semua" terpilih={!filter} onPress={() => setFilter(null)} />
          {DAFTAR_JENIS.map((k) => (
            <Chip key={k} label={JENIS[k].label} Ikon={JENIS[k].Ikon} terpilih={filter === k} onPress={() => setFilter(k)} />
          ))}
        </ScrollView>
        <View style={styles.legenda}>
          <View style={styles.titikLegenda} />
          <View style={styles.titikLegenda} />
          <View style={styles.titikLegenda} />
          <Text style={t('semibold', 11, colors.teks.sekunder)}>Makin pudar, makin lama dilaporkan</Text>
          <View style={styles.laporanLegenda} />
          <Text style={t('semibold', 11, colors.teks.sekunder)}>Belum terverifikasi</Text>
        </View>
      </View>

      <View style={styles.bawah} pointerEvents="box-none">
        {toast ? (
          <View style={styles.toast} accessibilityLiveRegion="polite">
            <Text style={t('bold', 13, colors.teks.terbalik)}>{toast}</Text>
          </View>
        ) : null}
        {galatMitra ? (
          <View style={[styles.kartuKosong, styles.galatMitra]}>
            <GalatBagian
              pesan={galatMitra.err.message}
              onCobaLagi={galatMitra.err.isNetworkError ? () => muatLapisan(galatMitra.jenis) : null}
            />
          </View>
        ) : null}
        <View style={styles.barisAksi} pointerEvents="box-none">
          {pesanLokasi ? <Text style={[t('semibold', 12, colors.risiko.hindariTeks), styles.pesan]}>{pesanLokasi}</Text> : null}
          <TombolBulat Ikon={Navigation} onPress={keLokasiSaya} label="Ke lokasiku" warnaIkon={colors.brand.biru} />
        </View>
        {memuat ? (
          <View style={[styles.kartuKosong, { gap: 10 }]}>
            <Skeleton tinggi={42} lebar={42} bulat={21} />
            <Skeleton tinggi={14} />
            <Skeleton tinggi={14} lebar="60%" />
          </View>
        ) : galat && !titik.length ? (
          <View style={styles.kartuKosong}>
            <KeadaanError pesan={galat.message} onCobaLagi={() => muat(refRegion.current)} />
          </View>
        ) : laporanTerpilih ? (
          <KartuLaporan
            laporan={laporanTerpilih}
            jarak={saya ? jarakMeter(saya, laporanTerpilih) : null}
            mengirim={mengirim}
            pesan={pesanKartu}
            onTanggapi={(jenis) => tanggapiLaporan(laporanTerpilih, jenis)}
          />
        ) : tempatTerpilih ? (
          <KartuTempat
            jenis={terpilih.jenis}
            tempat={tempatTerpilih}
            jarak={saya ? jarakMeter(saya, tempatTerpilih) : null}
            onPress={() =>
              navigation.navigate(terpilih.jenis === 'faskes' ? 'DetailFaskes' : 'DetailDestinasi', { id: tempatTerpilih.id })
            }
          />
        ) : titikTerpilih ? (
          <KartuRingkasTitik
            titik={titikTerpilih}
            jarak={saya ? jarakMeter(saya, titikTerpilih) : null}
            onPress={() => navigation.navigate('DetailTitikRawan', { id: titikTerpilih.id })}
          />
        ) : (
          <View style={styles.kartuKosong}>
            <KeadaanKosong
              judul="Tidak ada titik rawan di sini"
              pesan={
                tampilLaporan.length
                  ? 'Ada laporan warga yang belum terverifikasi. Ketuk penanda pucat untuk menanggapinya.'
                  : 'Geser peta untuk melihat area lain, atau laporkan kejadian di jalanmu.'
              }
              labelAksi="Lapor kondisi jalan"
              onAksi={() => navigation.navigate('LaporTab')}
            />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layar: { flex: 1, backgroundColor: colors.permukaan.latar },
  atas: { position: 'absolute', left: 0, right: 0, top: 0, gap: 12 },
  cari: {
    marginHorizontal: 16,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.permukaan.kartu,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    shadowColor: '#08244A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  filter: { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  pemisahChip: { width: 1, height: 22, backgroundColor: colors.garis.halus },
  legenda: {
    marginLeft: 16,
    marginRight: 16,
    alignSelf: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    paddingBottom: 6,
    paddingLeft: 10,
    paddingRight: 12,
    borderRadius: radius.input,
    backgroundColor: colors.permukaan.kartu,
  },
  titikLegenda: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.risiko.hindari },
  laporanLegenda: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginLeft: 6,
    backgroundColor: colors.risiko.hindariBg,
    borderWidth: 1.5,
    borderColor: colors.risiko.hindari,
  },
  bawah: { position: 'absolute', left: 12, right: 12, bottom: 12, gap: 12 },
  kartuTempat: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  galatMitra: { paddingVertical: 4 },
  toast: {
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: colors.teks.utama,
  },
  barisAksi: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, paddingRight: 4 },
  pesan: { flex: 1, backgroundColor: colors.permukaan.kartu, padding: 10, borderRadius: radius.input },
  kartuKosong: {
    backgroundColor: colors.permukaan.kartu,
    borderRadius: radius.tabBar,
    padding: 16,
    shadowColor: '#08244A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
});
