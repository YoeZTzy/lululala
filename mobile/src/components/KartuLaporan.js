import { StyleSheet, Text, View } from 'react-native';
import { ThumbsUp, X } from 'lucide-react-native';
import { colors, radius, t } from '../theme';
import { formatJarak } from '../utils/geo';
import { relatif } from '../utils/waktu';
import { JENIS, LABEL_BANTAH, labelKeparahan } from './IkonJenis';
import { PenandaLaporan } from './Penanda';
import Tombol from './Tombol';

// Kartu bawah Peta untuk laporan warga yang belum menjadi titik rawan (struktur KartuRingkasTitik,
// Figma 18:1041) + tombol tanggapan seperti Detail Titik Rawan.
export default function KartuLaporan({ laporan: l, jarak, mengirim, pesan, onTanggapi, style }) {
  const nama = (JENIS[l.incident_type] || JENIS.genangan).label;
  const bantah = LABEL_BANTAH[l.incident_type] || 'Sudah tidak ada';
  const persen = Math.round(l.confidence_score * 100);
  const terkunci = l.is_mine || Boolean(l.my_vote) || Boolean(mengirim);
  const status = l.is_mine
    ? 'Ini laporanmu. Tanggapan warga lain akan menaikkan skornya.'
    : l.my_vote
      ? `Kamu sudah menjawab: ${l.my_vote === 'confirmation' ? 'Masih ada' : bantah}.`
      : null;

  return (
    <View style={[styles.kartu, style]}>
      <View style={styles.kepala}>
        <View style={styles.wadahPenanda}>
          <PenandaLaporan jenis={l.incident_type} ukuran={30} />
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={styles.badge}>
            <View style={styles.titik} />
            <Text style={t('bold', 11, colors.teks.sekunder)}>Belum terverifikasi</Text>
          </View>
          <Text style={t('extrabold', 16, colors.teks.utama)} numberOfLines={1}>
            {nama} · {labelKeparahan(l.severity)}
          </Text>
          <Text style={t('medium', 12, colors.teks.sekunder)} numberOfLines={1}>
            Dilaporkan {relatif(l.created_at).toLowerCase()}
            {jarak != null ? ` · ${formatJarak(jarak)} darimu` : ''}
          </Text>
        </View>
      </View>

      {l.description ? (
        <Text style={[t('medium', 12, colors.teks.sekunder), { lineHeight: 17.4 }]} numberOfLines={2}>
          {l.description}
        </Text>
      ) : null}

      <View style={styles.keyakinan}>
        <Text style={t('semibold', 12, colors.teks.sekunder)}>Keyakinan</Text>
        <View style={styles.bar}>
          <View style={[styles.isi, { width: `${persen}%` }]} />
        </View>
        <Text style={t('extrabold', 13, colors.teks.utama)}>{persen}%</Text>
      </View>

      <View style={styles.warga}>
        <Text style={[t('bold', 12, colors.teks.utama), { flex: 1 }]}>
          {l.confirmations} konfirmasi · {l.disputes} bantahan
        </Text>
        <Text style={t('bold', 11, colors.teks.samar)}>Jadi titik rawan di 60%</Text>
      </View>

      <View style={styles.tombol}>
        <Tombol
          label="Masih ada"
          Ikon={ThumbsUp}
          onPress={() => onTanggapi('konfirmasi')}
          memuat={mengirim === 'konfirmasi'}
          disabled={terkunci}
          style={{ flex: 1 }}
        />
        <Tombol
          gaya="Sekunder"
          label={bantah}
          Ikon={X}
          onPress={() => onTanggapi('bantah')}
          memuat={mengirim === 'bantah'}
          disabled={terkunci}
          style={{ flex: 1 }}
        />
      </View>
      {status || pesan ? (
        <Text style={t('semibold', 12, colors.teks.sekunder)} accessibilityLiveRegion="polite">
          {pesan || status}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  kartu: {
    backgroundColor: colors.permukaan.kartu,
    borderRadius: radius.tabBar,
    padding: 16,
    gap: 12,
    shadowColor: '#08244A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  kepala: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  wadahPenanda: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  // Bentuk Badge Status (Figma 11:378) dengan warna netral.
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingLeft: 8,
    paddingRight: 10,
    paddingVertical: 4,
    borderRadius: radius.badgeStatus,
    backgroundColor: colors.permukaan.isian,
  },
  titik: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.teks.samar },
  keyakinan: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.garis.halus, overflow: 'hidden' },
  isi: { height: 6, borderRadius: 3, backgroundColor: colors.risiko.hindari },
  warga: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.garis.halus,
  },
  tombol: { flexDirection: 'row', gap: 10 },
});
