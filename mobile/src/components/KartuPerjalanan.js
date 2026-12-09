import { Pressable, StyleSheet, Text, View } from 'react-native';
import { CloudRain, LocateOff, Route } from 'lucide-react-native';
import { colors, t, warnaRisiko } from '../theme';
import { formatJarak } from '../utils/geo';
import { ringkasPenyebab } from '../utils/rute';
import { BadgeRisiko } from './Badge';

function kalimatCuaca(faktor) {
  if (faktor == null) return null;
  if (faktor <= 0) return 'Cuaca tidak menambah risiko saat ini.';
  return `Hujan ikut menaikkan risiko (faktor cuaca ${String(faktor).replace('.', ',')}).`;
}

// "Perjalanan ke sini": risiko rute Lululala dari lokasi pengguna ke faskes/destinasi.
// `risiko` = route_risk layanan integrasi; `lokasiDitolak` = izin lokasi tidak diberikan.
export default function KartuPerjalanan({ risiko, jarakM, lokasiDitolak, tanpaKoordinat, onAktifkanLokasi, style }) {
  const tingkat = risiko?.risk_level;
  const aksen = tingkat ? warnaRisiko[tingkat]?.utama : colors.garis.halus;

  let isi;
  if (tanpaKoordinat) {
    isi = <Text style={styles.teks}>Lokasi tempat ini belum tersedia, jadi risiko perjalanan belum bisa dinilai.</Text>;
  } else if (lokasiDitolak) {
    isi = (
      <View style={styles.baris}>
        <LocateOff size={16} color={colors.teks.samar} strokeWidth={2} />
        <Text style={[styles.teks, { flex: 1 }]}>Aktifkan lokasi untuk melihat risiko perjalanan</Text>
        {onAktifkanLokasi ? (
          <Pressable onPress={onAktifkanLokasi} accessibilityRole="button" hitSlop={8}>
            <Text style={t('bold', 12, colors.brand.biru)}>Aktifkan</Text>
          </Pressable>
        ) : null}
      </View>
    );
  } else if (!tingkat) {
    isi = <Text style={styles.teks}>{risiko?.message || 'Penilaian risiko perjalanan belum tersedia.'}</Text>;
  } else {
    const cuaca = kalimatCuaca(risiko.weather_factor);
    isi = (
      <>
        <Text style={[t('semibold', 13, colors.teks.utama), { lineHeight: 19 }]}>{ringkasPenyebab(risiko)}</Text>
        {cuaca ? (
          <View style={styles.baris}>
            <CloudRain size={14} color={colors.teks.samar} strokeWidth={2} />
            <Text style={[styles.teks, { flex: 1 }]}>{cuaca}</Text>
          </View>
        ) : null}
      </>
    );
  }

  return (
    <View style={[styles.kartu, { borderLeftColor: aksen }, style]}>
      <View style={styles.baris}>
        <Route size={16} color={colors.brand.biru} strokeWidth={2} />
        <Text style={[t('extrabold', 15, colors.teks.utama), { flex: 1 }]}>Perjalanan ke sini</Text>
        {tingkat && !lokasiDitolak ? <BadgeRisiko tingkat={tingkat} /> : null}
      </View>
      {jarakM != null && !lokasiDitolak ? (
        <Text style={t('bold', 12, colors.teks.sekunder)}>{formatJarak(jarakM)} dari lokasimu</Text>
      ) : null}
      {isi}
    </View>
  );
}

const styles = StyleSheet.create({
  kartu: {
    backgroundColor: colors.permukaan.latar,
    borderRadius: 16,
    borderLeftWidth: 4,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 8,
  },
  baris: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  teks: { ...t('medium', 12, colors.teks.sekunder), lineHeight: 18 },
});
