import { useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { ArrowLeft, BookOpen, ChevronDown, Info, MapPin, Navigation } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BannerSumber,
  GalatBagian,
  IkonJenis,
  ItemTitikRawan,
  JENIS,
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
import { posisiSaya } from '../utils/lokasi';
import { cuplikan, punyaKoordinat, teksCerita, urlRuteMaps } from '../utils/mitra';
import { relatif } from '../utils/waktu';

const TINGGI_PETA = 220;
const TUMPANG = 34;

async function muatDestinasi(id) {
  let saya = null;
  try {
    saya = await posisiSaya();
  } catch {
    saya = null;
  }
  const hasil = await ApiService.getDestinasiDetail(id, saya ? { fromLat: saya.lat, fromLon: saya.lon } : {});
  return { hasil, saya };
}

function KartuCerita({ cerita }) {
  const [buka, setBuka] = useState(false);
  const [lengkap, setLengkap] = useState(null);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState('');

  async function ketuk() {
    if (buka) return setBuka(false);
    setBuka(true);
    if (lengkap) return;
    setMemuat(true);
    setGalat('');
    try {
      const res = await ApiService.getCerita(cerita.id);
      setLengkap(res.data?.story || null);
      if (!res.data?.story) setGalat(res.data?.message || 'Cerita belum bisa dimuat.');
    } catch (err) {
      setGalat(err.message);
    } finally {
      setMemuat(false);
    }
  }

  const ringkas = cuplikan(teksCerita(cerita));
  const penuh = teksCerita(lengkap) || teksCerita(cerita);
  return (
    <Pressable
      onPress={ketuk}
      style={styles.cerita}
      accessibilityRole="button"
      accessibilityState={{ expanded: buka }}
      accessibilityHint={buka ? 'Tutup cerita' : 'Baca cerita lengkap'}
    >
      <View style={styles.baris8}>
        <BookOpen size={16} color={colors.brand.amber800} strokeWidth={2} />
        <Text style={[t('extrabold', 11, colors.brand.amber800), { flex: 1, letterSpacing: 0.66 }]}>CERITA BUDAYA</Text>
        <ChevronDown
          size={18}
          color={colors.brand.amber800}
          strokeWidth={2}
          style={{ transform: [{ rotate: buka ? '180deg' : '0deg' }] }}
        />
      </View>
      <Text style={t('extrabold', 16, colors.teks.utama)}>{cerita.title}</Text>
      {buka ? (
        memuat ? (
          <ActivityIndicator color={colors.brand.amber800} style={{ alignSelf: 'flex-start' }} />
        ) : (
          <>
            {penuh ? <Text style={[t('medium', 13, colors.teks.utama), { lineHeight: 21 }]}>{penuh}</Text> : null}
            {galat ? <Text style={t('semibold', 12, colors.teks.sekunder)}>{galat}</Text> : null}
            {lengkap?.source || cerita.source ? (
              <Text style={t('medium', 11, colors.teks.samar)}>Sumber: {lengkap?.source || cerita.source}</Text>
            ) : null}
          </>
        )
      ) : ringkas ? (
        <Text style={[t('medium', 13, colors.teks.sekunder), { lineHeight: 19 }]}>{ringkas}</Text>
      ) : (
        <Text style={t('semibold', 12, colors.brand.amber800)}>Ketuk untuk membaca</Text>
      )}
    </Pressable>
  );
}

export default function DetailDestinasiScreen({ navigation, route }) {
  const { id } = route.params;
  const insets = useSafeAreaInsets();
  const { data, memuat, galat, muatUlang } = useMuat(() => muatDestinasi(id), { saatFokus: false });

  const d = data?.hasil.data;
  const w = d?.destinasi;
  const saya = data?.saya;
  const adaKoordinat = punyaKoordinat(w);
  const sekitar = d?.nearby_hazards;
  const cerita = d?.featured_story || w?.stories?.[0] || null;

  return (
    <View style={styles.layar}>
      <BilahStatus gaya="dark" />
      <View style={{ height: insets.top + TINGGI_PETA }}>
        {adaKoordinat ? (
          <MapView
            style={StyleSheet.absoluteFill}
            initialRegion={{ latitude: w.lat, longitude: w.lon, latitudeDelta: 0.02, longitudeDelta: 0.02 }}
            mapPadding={{ top: insets.top, bottom: TUMPANG, left: 0, right: 0 }}
            toolbarEnabled={false}
          >
            <Marker coordinate={{ latitude: w.lat, longitude: w.lon }} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel={w.nama}>
              <PenandaTempat jenis="wisata" ukuran={44} />
            </Marker>
            {(sekitar?.hazards || []).map((h) => (
              <Marker key={h.id} coordinate={{ latitude: h.lat, longitude: h.lon }} anchor={{ x: 0.5, y: 0.5 }}>
                <View style={styles.titikRawanMini}>
                  <IkonJenis jenis={h.incident_type} size={12} color={colors.teks.terbalik} />
                </View>
              </Marker>
            ))}
            {saya ? (
              <Marker coordinate={{ latitude: saya.lat, longitude: saya.lon }} anchor={{ x: 0.5, y: 0.5 }} accessibilityLabel="Lokasimu">
                <PenandaLokasiSaya />
              </Marker>
            ) : null}
          </MapView>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.petaKosong]} />
        )}
        <TombolBulat Ikon={ArrowLeft} onPress={navigation.goBack} label="Kembali" style={[styles.kembali, { top: insets.top + 12 }]} />
      </View>

      <View style={styles.lembar}>
        <ScrollView contentContainerStyle={[styles.isi, { paddingBottom: 20 + insets.bottom }]}>
          <View style={styles.pegangan} />
          {memuat ? (
            <View style={{ gap: 12 }}>
              <Skeleton tinggi={20} lebar={80} />
              <Skeleton tinggi={28} lebar="70%" />
              <Skeleton tinggi={60} />
              <Skeleton tinggi={110} bulat={16} />
            </View>
          ) : galat ? (
            galat.status === 0 ? (
              <GalatBagian pesan={galat.message} onCobaLagi={galat.isNetworkError ? muatUlang : null} />
            ) : (
              <KeadaanError pesan={galat.message} onCobaLagi={muatUlang} />
            )
          ) : !w ? (
            <KeadaanError pesan={d?.message || 'Destinasi belum bisa dimuat.'} onCobaLagi={muatUlang} />
          ) : (
            <>
              <View style={{ gap: 6 }}>
                {w.kategori ? (
                  <View style={styles.label}>
                    <Text style={t('bold', 11, colors.brand.biruTua)}>
                      {w.kategori.charAt(0).toUpperCase() + w.kategori.slice(1)}
                    </Text>
                  </View>
                ) : null}
                <Text style={[t('extrabold', 24, colors.teks.utama), { letterSpacing: -0.48 }]}>{w.nama}</Text>
                {w.region ? (
                  <View style={styles.baris6}>
                    <MapPin size={13} color={colors.teks.samar} strokeWidth={2} />
                    <Text style={t('medium', 12, colors.teks.sekunder)}>{w.region}</Text>
                  </View>
                ) : null}
              </View>

              <BannerSumber hasil={data.hasil} />

              {w.description ? <Text style={[t('medium', 14, colors.teks.utama), { lineHeight: 22 }]}>{w.description}</Text> : null}
              {w.visit_information ? (
                <View style={styles.info}>
                  <Info size={15} color={colors.teks.samar} strokeWidth={2} />
                  <Text style={[t('medium', 13, colors.teks.sekunder), { flex: 1, lineHeight: 19 }]}>{w.visit_information}</Text>
                </View>
              ) : null}

              <KartuPerjalanan
                risiko={d.route_risk}
                jarakM={saya && adaKoordinat ? jarakMeter(saya, w) : null}
                lokasiDitolak={!saya}
                tanpaKoordinat={!adaKoordinat}
                onAktifkanLokasi={muatUlang}
              />

              {adaKoordinat ? (
                <Tombol
                  label="Buka rute di Maps"
                  Ikon={Navigation}
                  gaya="Sekunder"
                  onPress={() => Linking.openURL(urlRuteMaps(w, saya)).catch(() => {})}
                />
              ) : null}

              {sekitar ? (
                <View style={{ gap: 4 }}>
                  <Text style={[t('extrabold', 11, colors.teks.samar), { letterSpacing: 0.66 }]}>KONDISI JALAN SEKITAR</Text>
                  {sekitar.hazards?.length ? (
                    sekitar.hazards.map((h, i) => (
                      <ItemTitikRawan
                        key={h.id}
                        jenis={h.status === 'Aktif' ? 'Aktif' : 'Mereda'}
                        ikon={<IkonJenis jenis={h.incident_type} size={16} color={colors.teks.terbalik} />}
                        judul={(JENIS[h.incident_type] || JENIS.genangan).label}
                        keterangan={`${h.report_count ?? 1} laporan · ${relatif(h.last_report_at || h.updated_at).toLowerCase()}`}
                        nilai={`${Math.round((h.confidence_score || 0) * 100)}%`}
                        fraksi={h.confidence_score || 0}
                        onPress={() => navigation.navigate('DetailTitikRawan', { id: h.id })}
                        terakhir={i === sekitar.hazards.length - 1}
                      />
                    ))
                  ) : (
                    <Text style={[t('medium', 13, colors.teks.sekunder), { paddingVertical: 8 }]}>
                      {sekitar.source_status === 'fallback' ? sekitar.message : 'Tidak ada titik rawan di sekitar'}
                    </Text>
                  )}
                </View>
              ) : null}

              {cerita ? <KartuCerita cerita={cerita} /> : null}

              <Text style={styles.atribusi}>Data wisata: JejakNusantara</Text>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  layar: { flex: 1, backgroundColor: colors.permukaan.kartu },
  petaKosong: { backgroundColor: colors.brand.langit50 },
  kembali: { position: 'absolute', left: 16 },
  lembar: {
    flex: 1,
    marginTop: -TUMPANG,
    backgroundColor: colors.permukaan.kartu,
    borderTopLeftRadius: radius.header,
    borderTopRightRadius: radius.header,
  },
  isi: { paddingTop: 12, paddingHorizontal: 20, gap: 16 },
  pegangan: { width: 36, height: 4, borderRadius: radius.bar, backgroundColor: colors.garis.halus, alignSelf: 'center' },
  label: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.badgeStatus,
    backgroundColor: colors.brand.langit50,
  },
  baris6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  baris8: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  info: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  titikRawanMini: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.permukaan.kartu,
    backgroundColor: colors.risiko.hindari,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cerita: { backgroundColor: colors.brand.amber50, borderRadius: 16, padding: 16, gap: 8 },
  atribusi: { ...t('medium', 11, colors.teks.samar), textAlign: 'center', marginTop: 4 },
});
