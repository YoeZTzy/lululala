import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Info,
  LocateOff,
  MapPinOff,
  OctagonExclamationPoint,
  ShieldCheck,
  TriangleExclamationPoint,
} from 'lucide-react-native';
import { colors, t, warnaRisiko } from '../theme';
import { formatJarak } from '../utils/geo';
import { ringkasPenyebab } from '../utils/rute';

// Pola "kesimpulan risiko" Detail Rute (Figma 18:827), untuk perjalanan ke faskes/destinasi.
const KESIMPULAN = {
  Hindari: { judul: 'Sebaiknya hindari perjalanan ke sini', Ikon: OctagonExclamationPoint },
  Waspada: { judul: 'Waspada di perjalanan ke sini', Ikon: TriangleExclamationPoint },
  Aman: { judul: 'Perjalanan ke sini aman saat ini', Ikon: ShieldCheck },
};

function kalimatCuaca(faktor) {
  if (!faktor || faktor <= 0) return '';
  return ` Hujan ikut menaikkan risiko (faktor cuaca ${String(faktor).replace('.', ',')}).`;
}

// Catatan tanpa penilaian risiko: gaya "catatan privasi" (Figma 16:556).
function Catatan({ Ikon, teks, aksi, onAksi }) {
  return (
    <View style={styles.catatan}>
      <Ikon size={16} color={colors.brand.biruTua} strokeWidth={2} />
      <Text style={[t('medium', 12, colors.brand.biruTua), { flex: 1, lineHeight: 17.4 }]}>{teks}</Text>
      {onAksi ? (
        <Pressable onPress={onAksi} accessibilityRole="button" hitSlop={8}>
          <Text style={t('extrabold', 12, colors.brand.biru)}>{aksi}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// "Perjalanan ke sini": risiko rute Lululala dari lokasi pengguna ke faskes/destinasi.
// `risiko` = route_risk layanan integrasi (bisa null).
export default function KartuPerjalanan({ risiko, jarakM, lokasiDitolak, tanpaKoordinat, diLuarCakupan, onAktifkanLokasi }) {
  const jarak = jarakM != null ? `${formatJarak(jarakM)} dari lokasimu` : '';
  const k = KESIMPULAN[risiko?.risk_level];

  let isi;
  if (tanpaKoordinat) {
    isi = <Catatan Ikon={MapPinOff} teks="Lokasi tempat ini belum tersedia, jadi risiko perjalanan belum bisa dinilai." />;
  } else if (diLuarCakupan) {
    isi = <Catatan Ikon={MapPinOff} teks={[jarak, 'Di luar cakupan pemantauan jalan Kota Bandung'].filter(Boolean).join(' · ')} />;
  } else if (lokasiDitolak) {
    isi = (
      <Catatan Ikon={LocateOff} teks="Aktifkan lokasi untuk melihat risiko perjalanan" aksi="Aktifkan" onAksi={onAktifkanLokasi} />
    );
  } else if (!k) {
    isi = <Catatan Ikon={Info} teks={risiko?.message || 'Penilaian risiko perjalanan belum tersedia.'} />;
  } else {
    const w = warnaRisiko[risiko.risk_level];
    isi = (
      <View style={[styles.kesimpulan, { backgroundColor: w.bg }]}>
        <k.Ikon size={20} color={w.utama} strokeWidth={2} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={t('extrabold', 14, w.teks)}>{k.judul}</Text>
          <Text style={[t('medium', 12, w.teks), { lineHeight: 17.4 }]}>
            {jarak ? `${jarak}. ` : ''}
            {ringkasPenyebab(risiko)}
            {kalimatCuaca(risiko.weather_factor)}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 10 }}>
      <Text style={[t('extrabold', 11, colors.teks.samar), { letterSpacing: 0.66 }]}>PERJALANAN KE SINI</Text>
      {isi}
    </View>
  );
}

const styles = StyleSheet.create({
  kesimpulan: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: 16 },
  catatan: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.brand.langit50,
  },
});
