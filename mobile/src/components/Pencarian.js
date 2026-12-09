import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Cross, Landmark, MapPin, Search, X } from 'lucide-react-native';
import { colors, radius, t } from '../theme';
import { labelJenisFaskes } from '../utils/mitra';

const IKON = { faskes: Cross, wisata: Landmark, lokasi: MapPin };
export const TINGGI_KOLOM_CARI = 48;

// Kolom cari (Peta, PilihLokasi). Pasif = tombol; aktif = TextInput + tombol X. `cari` dari useCariTempat.
export function KolomCari({ cari, onBuka, style }) {
  if (!cari.aktif) {
    return (
      <Pressable
        style={[styles.kolom, style]}
        onPress={onBuka || cari.buka}
        accessibilityRole="search"
        accessibilityLabel="Cari jalan, faskes, atau wisata"
      >
        <Search size={18} color={colors.teks.samar} strokeWidth={2} />
        <Text style={t('medium', 14, colors.teks.samar)}>Cari jalan atau tempat</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.kolom, style]}>
      <Search size={18} color={colors.teks.samar} strokeWidth={2} />
      <TextInput
        autoFocus
        value={cari.kueri}
        onChangeText={cari.ubahKueri}
        placeholder="Cari jalan, faskes, atau wisata"
        placeholderTextColor={colors.teks.samar}
        returnKeyType="search"
        autoCorrect={false}
        style={[t('medium', 14, colors.teks.utama), styles.input]}
        accessibilityLabel="Cari jalan, faskes, atau wisata"
      />
      {cari.kueri ? (
        <Pressable onPress={() => cari.ubahKueri('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Kosongkan pencarian">
          <X size={18} color={colors.teks.sekunder} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );
}

// Kartu hasil di bawah kolom. Dirender di luar induk kolom: Android tidak meneruskan sentuhan di luar batas induk.
export function HasilCari({ cari, onPilih, style }) {
  if (!cari.aktif || !cari.adaHasil) return null;
  return (
    <View style={[styles.kartu, style]}>
      {cari.baris.map((h, i) => (
        <BarisCari key={h.id} hasil={h} pertama={i === 0} onPress={() => onPilih(h)} />
      ))}
      {cari.status ? (
        <Text
          style={[t('medium', 12, colors.teks.sekunder), styles.status, cari.baris.length > 0 && styles.garis]}
          accessibilityLiveRegion="polite"
        >
          {cari.status}
        </Text>
      ) : null}
    </View>
  );
}

function BarisCari({ hasil, pertama, onPress }) {
  const Ikon = IKON[hasil.tipe];
  const sub =
    hasil.tipe === 'faskes'
      ? [labelJenisFaskes(hasil.tempat.jenis), hasil.tempat.district && `Kec. ${hasil.tempat.district}`]
      : hasil.tipe === 'wisata'
        ? [hasil.tempat.kategori || 'Wisata', hasil.tempat.region]
        : ['Jalan/tempat'];
  return (
    <Pressable onPress={onPress} style={[styles.baris, !pertama && styles.garis]} accessibilityRole="button">
      <View style={styles.ikon}>
        <Ikon size={16} color={colors.brand.biruTua} strokeWidth={2} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={t('semibold', 14, colors.teks.utama)} numberOfLines={1}>
          {hasil.nama}
        </Text>
        <Text style={t('medium', 12, colors.teks.sekunder)} numberOfLines={1}>
          {sub.filter(Boolean).join(' · ')}
        </Text>
      </View>
    </Pressable>
  );
}

const bayangan = {
  shadowColor: '#08244A',
  shadowOffset: { width: 0, height: 8 },
  shadowOpacity: 0.12,
  shadowRadius: 12,
};

const styles = StyleSheet.create({
  kolom: {
    height: TINGGI_KOLOM_CARI,
    borderRadius: TINGGI_KOLOM_CARI / 2,
    backgroundColor: colors.permukaan.kartu,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    ...bayangan,
    elevation: 6,
  },
  input: { flex: 1, height: TINGGI_KOLOM_CARI, paddingVertical: 0 },
  kartu: {
    position: 'absolute',
    paddingVertical: 4,
    borderRadius: radius.input,
    backgroundColor: colors.permukaan.kartu,
    ...bayangan,
    elevation: 8,
  },
  baris: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 14, paddingVertical: 8 },
  garis: { borderTopWidth: 1, borderTopColor: colors.garis.halus },
  ikon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.brand.langit50,
  },
  status: { paddingHorizontal: 14, paddingVertical: 12 },
});
