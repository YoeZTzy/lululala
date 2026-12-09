import { StyleSheet, Text, View } from 'react-native';
import { CloudOff, History } from 'lucide-react-native';
import { colors, t } from '../theme';
import { sumberPerluDitandai } from '../utils/mitra';

// Satu baris lembut tentang asal data mitra. Hanya tampil bila fallback atau cache > 10 menit.
// `hasil` = keluaran ApiService.getFaskes/... ({ data, fromCache, cachedAt }); fromCache = data tersimpan di HP (offline).
export default function BannerSumber({ hasil, style }) {
  if (!sumberPerluDitandai(hasil)) return null;
  const offline = hasil.fromCache;
  const status = hasil.data.source_status;

  const Ikon = offline || status === 'fallback' ? CloudOff : History;
  const pesan = offline
    ? 'Offline: menampilkan data yang tersimpan di HP.'
    : hasil.data.message || (status === 'cached' ? 'Data mitra dari simpanan sementara.' : 'Data mitra sedang terbatas.');

  return (
    <View style={[styles.banner, style]} accessibilityRole="text">
      <Ikon size={16} color={colors.brand.amber800} strokeWidth={2} />
      <Text style={[t('medium', 12, colors.brand.amber800), { flex: 1, lineHeight: 17.4 }]} numberOfLines={2}>
        {pesan}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.brand.amber50,
  },
});
