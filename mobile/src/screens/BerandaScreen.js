import { useRef } from 'react';
import { Animated, Platform, Pressable, RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SvgXml } from 'react-native-svg';
import MapView, { Marker } from 'react-native-maps';
import { Bell, ChevronRight, CloudRain, LocateOff, Plus, Route, Sun } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { berandaHujan, berandaTekstur, loncengTitik } from '../assets/svg';
import {
  AvatarWarga,
  BannerSumber,
  BarisRute,
  GalatBagian,
  KartuRute,
  KeadaanKosong,
  Penanda,
  Skeleton,
} from '../components';
import BilahStatus from '../components/BilahStatus';
import TiraiStatus from '../components/TiraiStatus';
import { titikGradien } from '../components/gradien';
import { useAuth } from '../context/AuthContext';
import useMuat from '../hooks/useMuat';
import ApiService from '../services/ApiService';
import { ambilModaBanyak } from '../services/modaRute';
import { colors, radius, t } from '../theme';
import { labelHujan } from '../utils/cuaca';
import { regionUntuk } from '../utils/geo';
import { formatJam, labelHari, labelSisa } from '../utils/jadwal';
import { muatDenganLokasi } from '../utils/lokasi';
import { diLuarCakupan, ketRisikoKosong } from '../utils/mitra';
import { MODA, parseSegments } from '../utils/jalur';
import { namaRute, ringkasPenyebab, titikGarisMini, ujungRute, urutkanJadwal } from '../utils/rute';
import { labelWaktuCuaca, sapaan } from '../utils/waktu';

// Header cuaca Figma: tinggi 252 (32 status bar + 220), gradien 132.75deg.
const GRADIEN_CUACA = { sudut: 132.75, warna: ['#0C447C', '#378ADD'], lokasi: [0.0714, 0.7857] };
const TINGGI_HEADER = 220;
const ATAS_KARTU = 108; // posisi Kartu Rute dari bawah status bar

async function muatBeranda(token) {
  const [ringkasan, rute, peringatan] = await Promise.all([
    ApiService.getSummary().catch(() => null),
    ApiService.getCommutes(token, { includeRisk: true }),
    ApiService.getAlerts(token).catch(() => null),
  ]);
  const daftar = rute.data?.items || [];
  const moda = await ambilModaBanyak(daftar.map((r) => r.id));
  return {
    ringkasan: ringkasan?.data || null,
    rute: daftar.map((r) => ({ ...r, moda: moda[r.id] || null })),
    adaPeringatan: (peringatan?.data?.items || []).length > 0,
    dariCache: Boolean(rute.fromCache),
  };
}

// 1–2 faskes terdekat + risiko perjalanan ke sana. Tanpa lokasi tetap dimuat (tanpa jarak/risiko).
function muatFaskesTerdekat() {
  return muatDenganLokasi((saya) =>
    ApiService.getFaskes(saya ? { lat: saya.lat, lon: saya.lon, includeRisk: true, riskLimit: 2 } : {})
  );
}

// Kolom kiri Baris Rute: "0,9" + "km".
function angkaKm(km) {
  return km == null ? '–' : km.toFixed(1).replace('.', ',');
}

function KartuFaskesTerdekat({ muatan, onBuka }) {
  const { data, memuat, galat, muatUlang } = muatan;
  let isi;
  if (memuat) {
    isi = (
      <View style={{ gap: 10, paddingVertical: 14 }}>
        <Skeleton tinggi={16} lebar="70%" />
        <Skeleton tinggi={16} lebar="55%" />
      </View>
    );
  } else if (galat) {
    isi = <GalatBagian pesan={galat.message} onCobaLagi={galat.isNetworkError ? muatUlang : null} />;
  } else {
    const items = (data.hasil.data?.items || []).slice(0, 2);
    isi = (
      <>
        <BannerSumber hasil={data.hasil} style={{ marginTop: 12 }} />
        {!data.saya ? (
          <View style={styles.catatanLokasi}>
            <LocateOff size={16} color={colors.brand.biruTua} strokeWidth={2} />
            <Text style={[t('medium', 12, colors.brand.biruTua), { flex: 1, lineHeight: 17.4 }]}>
              Aktifkan lokasi untuk melihat faskes terdekat dan risiko perjalanannya
            </Text>
            <Pressable onPress={muatUlang} accessibilityRole="button" hitSlop={8}>
              <Text style={t('extrabold', 12, colors.brand.biru)}>Aktifkan</Text>
            </Pressable>
          </View>
        ) : null}
        {items.length ? (
          items.map((f, i) => {
            const luar = diLuarCakupan(f);
            return (
              <BarisRute
                key={f.id}
                jam={angkaKm(f.distance_km)}
                hari="km"
                rute={f.nama}
                tingkat={luar ? null : f.route_risk?.risk_level}
                keterangan={ketRisikoKosong(f)}
                tambahan={f.readiness_status}
                onPress={() => onBuka(f)}
                terakhir={i === items.length - 1}
              />
            );
          })
        ) : (
          <Text style={[t('medium', 13, colors.teks.sekunder), { paddingVertical: 16 }]}>Belum ada data faskes di sekitarmu.</Text>
        )}
      </>
    );
  }
  return (
    <>
      <View style={styles.judulDaftar}>
        <Text style={[t('extrabold', 16, colors.teks.utama), { flex: 1 }]}>Faskes terdekat</Text>
        <Text style={t('medium', 11, colors.teks.samar)}>SetaraSehat</Text>
      </View>
      <View style={[styles.kartuPutih, styles.daftar]}>{isi}</View>
    </>
  );
}

export default function BerandaScreen({ navigation }) {
  const { token, user } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { data, memuat, menyegarkan, galat, muatUlang, segarkan } = useMuat(() => muatBeranda(token));
  const faskes = useMuat(muatFaskesTerdekat, { saatFokus: false });

  const tinggiHeader = insets.top + TINGGI_HEADER;
  const scrollY = useRef(new Animated.Value(0)).current;
  const g = titikGradien(GRADIEN_CUACA.sudut, width, tinggiHeader);
  const namaDepan = (user?.name || '').split(' ')[0];
  const cuaca = labelHujan(data?.ringkasan?.weather?.rain_mm);
  const IkonCuaca = cuaca.hujan ? CloudRain : Sun;
  const waktuCuaca = labelWaktuCuaca(data?.ringkasan?.weather?.recorded_at);
  // Data cuaca basi (> 3 jam) tidak diklaim sebagai kondisi sekarang.
  const teksCuaca = !data?.ringkasan
    ? 'Bandung'
    : waktuCuaca?.basi
      ? `Cuaca terakhir · ${waktuCuaca.teks}`
      : `${cuaca.label} · Bandung${waktuCuaca ? ` · diperbarui ${waktuCuaca.teks}` : ''}`;
  const warnaCuaca = waktuCuaca?.basi ? 'rgba(255,255,255,0.7)' : colors.teks.terbalik;

  const terjadwal = urutkanJadwal(data?.rute || []);
  const berikut = terjadwal[0];
  const lainnya = terjadwal.slice(1);

  const semuaTitik = new Map();
  (data?.rute || []).forEach((r) => (r.risk?.causes || []).forEach((c) => semuaTitik.set(c.id, c)));
  const titikSekitar = [...semuaTitik.values()];

  const keDetail = (rute) => navigation.navigate('DetailRute', { id: rute.id });
  const keTambah = () => navigation.navigate('TambahRute');

  return (
    <View style={styles.layar}>
      <BilahStatus gaya="light" />
      <Animated.ScrollView
        contentContainerStyle={{ paddingBottom: 20 }}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={menyegarkan}
            onRefresh={() => {
              segarkan();
              faskes.segarkan();
            }}
            progressViewOffset={insets.top}
          />
        }
      >
        <LinearGradient
          colors={GRADIEN_CUACA.warna}
          locations={GRADIEN_CUACA.lokasi}
          start={g.start}
          end={g.end}
          style={[styles.header, { height: tinggiHeader }]}
        >
          <View style={[styles.lapisan, { left: 2.8, top: insets.top - 32 + 5.4 }]} pointerEvents="none">
            <SvgXml xml={berandaHujan} width={344.1} height={259.1} />
          </View>
          <View style={[styles.lapisan, { left: -17, top: insets.top - 32 - 17 }]} pointerEvents="none">
            <SvgXml xml={berandaTekstur} width={394} height={286} />
          </View>
          <View style={[styles.sapaan, { marginTop: insets.top + 14 }]}>
            <View style={styles.sapaanTeks}>
              <Text style={t('extrabold', 20, colors.teks.terbalik)} numberOfLines={1}>
                {sapaan()}
                {namaDepan ? `, ${namaDepan}` : ''}
              </Text>
              <View style={styles.cuaca}>
                <IkonCuaca size={15} color={warnaCuaca} strokeWidth={2} />
                <Text style={[t('semibold', 12, warnaCuaca), { flexShrink: 1 }]} numberOfLines={1}>
                  {teksCuaca}
                </Text>
              </View>
            </View>
            <View
              style={styles.lonceng}
              accessibilityLabel={data?.adaPeringatan ? 'Ada peringatan rute' : 'Tidak ada peringatan'}
            >
              <Bell size={20} color={colors.teks.terbalik} strokeWidth={2} />
              {data?.adaPeringatan ? (
                <View style={styles.titikLonceng}>
                  <SvgXml xml={loncengTitik} width={9} height={9} />
                </View>
              ) : null}
            </View>
          </View>
          <Text style={[styles.labelBerikut, { top: insets.top + ATAS_KARTU - 22 }]}>RUTE BERIKUTNYA</Text>
        </LinearGradient>

        <View style={[styles.isi, { marginTop: ATAS_KARTU - TINGGI_HEADER }]}>
          {memuat ? (
            <View style={[styles.kartuPutih, styles.bayanganKartu, { gap: 12, padding: 18 }]}>
              <Skeleton tinggi={30} lebar={100} />
              <Skeleton tinggi={22} />
              <Skeleton tinggi={14} lebar="80%" />
            </View>
          ) : galat && !data ? (
            <View style={[styles.kartuPutih, styles.bayanganKartu, { paddingHorizontal: 16, paddingVertical: 6 }]}>
              <GalatBagian pesan="Rute rutinmu belum bisa dimuat." galat={galat} onCobaLagi={muatUlang} />
            </View>
          ) : !berikut ? (
            <View style={[styles.kartuPutih, styles.bayanganKartu]}>
              <KeadaanKosong
                Ikon={Route}
                judul="Belum ada rute rutin"
                pesan="Tambahkan rute harianmu, kami pantau kondisinya setiap pagi."
                labelAksi="Tambah rute"
                onAksi={keTambah}
              />
            </View>
          ) : (
            <KartuRute
              style={styles.bayanganKartu}
              jam={formatJam(berikut.rute.departure_time)}
              hari={[
                'Berangkat',
                berikut.waktu ? labelSisa(berikut.waktu) : labelHari(berikut.rute.days_list),
                MODA[berikut.rute.moda]?.label,
              ]
                .filter(Boolean)
                .join(' · ')}
              tingkat={berikut.rute.risk?.risk_level || 'Aman'}
              {...ujungRute(berikut.rute)}
              titik={titikGarisMini(berikut.rute, berikut.rute.risk?.causes)}
              jalur={parseSegments(berikut.rute.segments_json)}
              penyebab={ringkasPenyebab(berikut.rute.risk)}
              onPress={() => keDetail(berikut.rute)}
            />
          )}

          {!memuat && data && data.rute.length > 0 ? (
            <>
              <View style={styles.judulDaftar}>
                <Text style={[t('extrabold', 16, colors.teks.utama), { flex: 1 }]}>Rute lainnya</Text>
                <Pressable onPress={keTambah} style={styles.tambah} accessibilityRole="button" hitSlop={8}>
                  <Plus size={16} color={colors.brand.biru} strokeWidth={2} />
                  <Text style={t('extrabold', 13, colors.brand.biru)}>Tambah</Text>
                </Pressable>
              </View>
              {lainnya.length ? (
                <View style={[styles.kartuPutih, styles.daftar]}>
                  {lainnya.map(({ rute }, i) => (
                    <BarisRute
                      key={rute.id}
                      jam={formatJam(rute.departure_time)}
                      hari={labelHari(rute.days_list)}
                      rute={namaRute(rute)}
                      tingkat={rute.risk?.risk_level}
                      onPress={() => keDetail(rute)}
                      terakhir={i === lainnya.length - 1}
                    />
                  ))}
                </View>
              ) : (
                <View style={[styles.kartuPutih, styles.daftar]}>
                  <Text style={[t('medium', 13, colors.teks.sekunder), { paddingVertical: 16 }]}>
                    Baru satu rute. Tambah rute pulang atau akhir pekan.
                  </Text>
                </View>
              )}

              <Pressable
                style={[styles.kartuPutih, styles.sekitar]}
                onPress={() => navigation.navigate('PetaTab', { screen: 'Peta' })}
                accessibilityRole="button"
                accessibilityLabel="Lihat titik rawan di peta"
              >
                <View style={styles.petaMini} pointerEvents="none">
                  <MapView
                    style={StyleSheet.absoluteFill}
                    initialRegion={regionUntuk(
                      titikSekitar.length
                        ? titikSekitar.map((c) => ({ lat: c.lat, lon: c.lon }))
                        : [
                            { lat: berikut.rute.origin_lat, lon: berikut.rute.origin_lon },
                            { lat: berikut.rute.dest_lat, lon: berikut.rute.dest_lon },
                          ]
                    )}
                    liteMode={Platform.OS === 'android'}
                    scrollEnabled={false}
                    zoomEnabled={false}
                    rotateEnabled={false}
                    pitchEnabled={false}
                    toolbarEnabled={false}
                  >
                    {titikSekitar.map((c) => (
                      <Marker key={c.id} coordinate={{ latitude: c.lat, longitude: c.lon }} anchor={{ x: 0.5, y: 0.5 }}>
                        <Penanda status={c.status === 'Mereda' ? 'Mereda' : 'Aktif'} jenis={c.incident_type} ukuran={37.2} />
                      </Marker>
                    ))}
                  </MapView>
                </View>
                <View style={styles.warga}>
                  <AvatarWarga jumlah={data.ringkasan?.reporters_today} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={t('extrabold', 13, colors.teks.utama)}>
                      {data.ringkasan?.reporters_today
                        ? `${data.ringkasan.reporters_today} warga melapor hari ini`
                        : 'Belum ada laporan hari ini'}
                    </Text>
                    <Text style={t('medium', 12, colors.teks.sekunder)}>
                      {titikSekitar.length
                        ? `${titikSekitar.length} titik rawan di sekitar rutemu`
                        : 'Tidak ada titik rawan di sekitar rutemu'}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.teks.samar} strokeWidth={2} />
                </View>
              </Pressable>
            </>
          ) : null}

          {!memuat ? <KartuFaskesTerdekat muatan={faskes} onBuka={(f) => navigation.navigate('DetailFaskes', { id: f.id })} /> : null}
        </View>
      </Animated.ScrollView>
      <TiraiStatus gradien={GRADIEN_CUACA} tinggiGradien={tinggiHeader} scrollY={scrollY} />
    </View>
  );
}

const styles = StyleSheet.create({
  layar: { flex: 1, backgroundColor: colors.permukaan.latar },
  header: {
    overflow: 'hidden',
    borderBottomLeftRadius: radius.header,
    borderBottomRightRadius: radius.header,
    paddingHorizontal: 16,
  },
  lapisan: { position: 'absolute' },
  sapaan: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  sapaanTeks: { flex: 1, gap: 4 },
  cuaca: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lonceng: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titikLonceng: { position: 'absolute', left: 24, top: 9 },
  labelBerikut: { position: 'absolute', left: 20, ...t('extrabold', 11, colors.teks.terbalik), letterSpacing: 0.88 },
  isi: { paddingHorizontal: 16 },
  kartuPutih: {
    backgroundColor: colors.permukaan.kartu,
    borderWidth: 1,
    borderColor: colors.garis.halus,
    borderRadius: radius.kartu,
  },
  // drop-shadow 0 12 14 rgba(8,36,74,0.14)
  bayanganKartu: {
    shadowColor: '#08244A',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 8,
  },
  judulDaftar: { height: 24, flexDirection: 'row', alignItems: 'center', marginTop: 22 },
  tambah: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  daftar: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 2 },
  sekitar: { marginTop: 14, overflow: 'hidden' },
  petaMini: { height: 96, backgroundColor: colors.permukaan.latar },
  // Gaya "catatan privasi" (Figma 16:556).
  catatanLokasi: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.brand.langit50,
  },
  warga: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
});
