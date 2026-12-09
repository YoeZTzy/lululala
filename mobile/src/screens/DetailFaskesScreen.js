import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { ArrowLeft, BookOpen, Clock, MapPin, Navigation } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BannerSumber,
  GalatBagian,
  KartuPerjalanan,
  KeadaanError,
  PenandaLokasiSaya,
  PenandaTempat,
  Skeleton,
  Tombol,
} from '../components';
import BilahStatus from '../components/BilahStatus';
import TombolBulat from '../components/TombolBulat';
import useMuat from '../hooks/useMuat';
import ApiService from '../services/ApiService';
import { colors, radius, t } from '../theme';
import { jarakMeter } from '../utils/geo';
import { muatDenganLokasi } from '../utils/lokasi';
import { diLuarCakupan, labelJenisFaskes, persenKesiapan, punyaKoordinat, urlRuteMaps } from '../utils/mitra';
import { relatif } from '../utils/waktu';

// Sama dengan Detail Titik Rawan (Figma 19:932): peta 280 dikurangi status bar, lembar menumpang 34.
const TINGGI_PETA = 248;
const TUMPANG = 34;

function warnaKesiapan(persen) {
  if (persen == null) return colors.teks.samar;
  if (persen >= 70) return colors.risiko.aman;
  return persen >= 40 ? colors.risiko.waspada : colors.risiko.hindari;
}

export default function DetailFaskesScreen({ navigation, route }) {
  const { id } = route.params;
  const insets = useSafeAreaInsets();
  // route_risk dari daftar hanya ada untuk faskes terdekat; di sini selalu dinilai dari lokasi pengguna.
  const { data, memuat, galat, muatUlang } = useMuat(
    () => muatDenganLokasi((saya) => ApiService.getFaskesDetail(id, saya ? { fromLat: saya.lat, fromLon: saya.lon } : {})),
    { saatFokus: false }
  );

  const d = data?.hasil.data;
  const f = d?.faskes;
  const kesiapan = d?.readiness;
  const saya = data?.saya;
  const adaKoordinat = punyaKoordinat(f);
  const persen = persenKesiapan(kesiapan?.readiness_score ?? f?.readiness_score);
  const status = kesiapan?.readiness_status || f?.readiness_status;

  return (
    <View style={styles.layar}>
      <BilahStatus gaya="dark" />
      <View style={{ height: insets.top + TINGGI_PETA }}>
        {adaKoordinat ? (
          <MapView
            style={StyleSheet.absoluteFill}
            initialRegion={{ latitude: f.lat, longitude: f.lon, latitudeDelta: 0.012, longitudeDelta: 0.012 }}
            mapPadding={{ top: insets.top, bottom: TUMPANG, left: 0, right: 0 }}
            toolbarEnabled={false}
          >
            <Marker coordinate={{ latitude: f.lat, longitude: f.lon }} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel={f.nama}>
              <PenandaTempat jenis="faskes" ukuran={44} />
            </Marker>
            {saya ? (
              <Marker coordinate={{ latitude: saya.lat, longitude: saya.lon }} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel="Lokasimu">
                <PenandaLokasiSaya />
              </Marker>
            ) : null}
          </MapView>
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.garis.halus }]} />
        )}
        <TombolBulat Ikon={ArrowLeft} onPress={navigation.goBack} label="Kembali" style={[styles.kembali, { top: insets.top + 12 }]} />
      </View>

      <View style={styles.lembar}>
        <ScrollView contentContainerStyle={[styles.isi, { paddingBottom: 20 + insets.bottom }]}>
          <View style={styles.pegangan} />
          {memuat ? (
            <View style={{ gap: 12 }}>
              <Skeleton tinggi={20} lebar={70} />
              <Skeleton tinggi={28} lebar="70%" />
              <Skeleton tinggi={120} bulat={16} />
              <Skeleton tinggi={70} bulat={16} />
            </View>
          ) : galat ? (
            galat.status === 0 ? (
              <GalatBagian pesan={galat.message} onCobaLagi={galat.isNetworkError ? muatUlang : null} />
            ) : (
              <KeadaanError pesan={galat.message} onCobaLagi={muatUlang} />
            )
          ) : (
            <>
              <View style={{ gap: 6 }}>
                <View style={styles.baris6}>
                  <View style={styles.label}>
                    <Text style={t('bold', 11, colors.brand.biruTua)}>{labelJenisFaskes(f.jenis)}</Text>
                  </View>
                  {f.area_category ? (
                    <View style={[styles.label, { backgroundColor: colors.permukaan.isian }]}>
                      <Text style={t('bold', 11, colors.teks.sekunder)}>
                        {f.area_category.charAt(0).toUpperCase() + f.area_category.slice(1)}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[t('extrabold', 24, colors.teks.utama), { letterSpacing: -0.48 }]}>{f.nama}</Text>
                <View style={styles.baris6}>
                  <MapPin size={13} color={colors.teks.samar} strokeWidth={2} />
                  <Text style={[t('medium', 12, colors.teks.sekunder), { flexShrink: 1 }]} numberOfLines={1}>
                    {f.district ? `Kec. ${f.district}` : 'Bandung'}
                  </Text>
                </View>
              </View>

              <BannerSumber hasil={data.hasil} />

              <View style={styles.skor}>
                <View style={styles.baris8}>
                  <Text style={[t('semibold', 12, colors.teks.sekunder), { flex: 1 }]}>Kesiapan layanan</Text>
                  <Text style={t('extrabold', 22, colors.teks.utama)}>
                    {persen != null ? persen : '–'}
                    <Text style={t('bold', 13, colors.teks.samar)}>/100</Text>
                  </Text>
                </View>
                <View style={styles.bar}>
                  <View style={[styles.isiBar, { width: `${persen || 0}%`, backgroundColor: warnaKesiapan(persen) }]} />
                </View>
                {status ? <Text style={t('bold', 13, colors.teks.utama)}>{status}</Text> : null}
                <Text style={[t('medium', 12, colors.teks.sekunder), { lineHeight: 18 }]}>
                  {kesiapan?.confirmation_count_24h
                    ? `${kesiapan.confirmation_count_24h} laporan kesiapan dalam 24 jam`
                    : 'Belum ada laporan kesiapan dalam 24 jam'}
                  {kesiapan?.last_confirmed_at ? ` · terakhir dikonfirmasi ${relatif(kesiapan.last_confirmed_at).toLowerCase()}` : ''}
                </Text>
              </View>

              {f.operating_hours || f.services?.length ? (
                <View style={{ gap: 10 }}>
                  <Text style={styles.judulBagian}>LAYANAN</Text>
                  {f.operating_hours ? (
                    <View style={styles.baris6}>
                      <Clock size={13} color={colors.teks.samar} strokeWidth={2} />
                      <Text style={t('semibold', 13, colors.teks.utama)}>{f.operating_hours}</Text>
                    </View>
                  ) : null}
                  {f.services?.length ? (
                    <View style={styles.layanan}>
                      {f.services.map((s) => (
                        <View key={s} style={[styles.label, { backgroundColor: colors.permukaan.latar }]}>
                          <Text style={t('bold', 11, colors.teks.utama)}>{s}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </View>
              ) : null}

              <KartuPerjalanan
                risiko={d.route_risk}
                jarakM={saya && adaKoordinat ? jarakMeter(saya, f) : null}
                lokasiDitolak={!saya}
                tanpaKoordinat={!adaKoordinat}
                diLuarCakupan={diLuarCakupan(f)}
                onAktifkanLokasi={muatUlang}
              />

              {adaKoordinat ? (
                <Tombol
                  label="Buka rute di Maps"
                  Ikon={Navigation}
                  gaya="Sekunder"
                  onPress={() => Linking.openURL(urlRuteMaps(f, saya)).catch(() => {})}
                />
              ) : null}

              {d.articles?.length ? (
                <View style={{ gap: 4 }}>
                  <Text style={styles.judulBagian}>ARTIKEL KESEHATAN</Text>
                  {d.articles.map((a, i) => (
                    <View key={a.id} style={[styles.artikel, i < d.articles.length - 1 && styles.garisBawah]}>
                      <View style={styles.ikonArtikel}>
                        <BookOpen size={16} color={colors.teks.terbalik} strokeWidth={2} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={t('bold', 14, colors.teks.utama)}>{a.title}</Text>
                        <Text style={[t('medium', 12, colors.teks.sekunder), { lineHeight: 17.4 }]} numberOfLines={3}>
                          {a.summary}
                        </Text>
                        {a.reference_source ? (
                          <Text style={t('medium', 11, colors.teks.samar)}>Sumber: {a.reference_source}</Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              <Text style={styles.atribusi}>Data faskes: SetaraSehat</Text>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layar: { flex: 1, backgroundColor: colors.permukaan.kartu },
  kembali: { position: 'absolute', left: 16 },
  lembar: {
    flex: 1,
    marginTop: -TUMPANG,
    backgroundColor: colors.permukaan.kartu,
    borderTopLeftRadius: radius.header,
    borderTopRightRadius: radius.header,
  },
  isi: { paddingTop: 12, paddingHorizontal: 20, gap: 16 },
  pegangan: { width: 36, height: 4, borderRadius: radius.bar, backgroundColor: colors.garis.halus },
  // Bentuk Badge Status (Figma 11:378).
  label: {
    alignSelf: 'flex-start',
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: radius.badgeStatus,
    backgroundColor: colors.brand.langit50,
  },
  baris6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  baris8: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  judulBagian: { ...t('extrabold', 11, colors.teks.samar), letterSpacing: 0.66 },
  skor: { backgroundColor: colors.permukaan.latar, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  bar: { height: 8, borderRadius: 4, backgroundColor: colors.garis.halus, overflow: 'hidden' },
  isiBar: { height: 8, borderRadius: 4 },
  layanan: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // Baris gaya Item Titik Rawan (Figma 15:409).
  artikel: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12 },
  garisBawah: { borderBottomWidth: 1, borderBottomColor: colors.garis.halus },
  ikonArtikel: {
    width: 32,
    height: 32,
    borderRadius: radius.ikonBulat,
    backgroundColor: colors.brand.biru,
    alignItems: 'center',
    justifyContent: 'center',
  },
  atribusi: { ...t('medium', 11, colors.teks.samar), textAlign: 'center', marginTop: 4 },
});
