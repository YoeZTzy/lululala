import { Animated, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { titikGradien } from './gradien';

// Penutup area status bar untuk layar yang header gradiennya ikut digulir: potongan gradien yang sama
// (setinggi `tinggiGradien`, sudut sama) dipotong setinggi status bar, sehingga konten tidak pernah
// tampil di bawah jam/ikon. Dengan `scrollY`, penutup baru muncul begitu layar digulir, agar tekstur
// header saat diam tetap utuh.
export default function TiraiStatus({ gradien, tinggiGradien, scrollY }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const g = titikGradien(gradien.sudut, width, tinggiGradien);
  const opacity = scrollY
    ? scrollY.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: 'clamp' })
    : 1;
  return (
    <Animated.View pointerEvents="none" style={[styles.tirai, { height: insets.top, opacity }]}>
      <LinearGradient
        colors={gradien.warna}
        locations={gradien.lokasi}
        start={g.start}
        end={g.end}
        style={{ width, height: tinggiGradien }}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tirai: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden', zIndex: 10 },
});
