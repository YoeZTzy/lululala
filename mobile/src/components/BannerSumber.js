import { StyleSheet, Text, View } from 'react-native';
import { CloudOff, History } from 'lucide-react-native';
import { colors, radius, t } from '../theme';

// Satu baris lembut tentang asal data mitra. Disembunyikan bila data live.
// `hasil` = keluaran ApiService.getFaskes/... ({ data, fromCache }); fromCache = data tersimpan di HP (offline).
export default function BannerSumber({ hasil, style }) {
  if (!hasil?.data) return null;
  const offline = hasil.fromCache;
  const status = hasil.data.source_status;
  if (!offline && (!status || status === 'live')) return null;

  const Ikon = offline || status === 'fallback' ? CloudOff : History;
  const pesan = offline
    ? 'Offline: menampilkan data yang tersimpan di HP.'
    : hasil.data.message || (status === 'cached' ? 'Data mitra dari simpanan sementara.' : 'Data mitra sedang terbatas.');

  return (
    <View style={[styles.banner, style]} accessibilityRole="text">
      <Ikon size={14} color={colors.brand.amber800} strokeWidth={2} />
      <Text style={[t('semibold', 12, colors.brand.amber800), { flex: 1 }]} numberOfLines={2}>
        {pesan}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.input,
    backgroundColor: colors.brand.amber50,
  },
});
