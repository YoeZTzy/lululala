import { Car, Droplets, OctagonExclamationPoint, TriangleExclamationPoint, WavesHorizontal } from 'lucide-react-native';

// Jenis kejadian backend -> ikon & label.
export const JENIS = {
  genangan: { label: 'Genangan', Ikon: Droplets },
  banjir: { label: 'Banjir', Ikon: WavesHorizontal },
  macet_parah: { label: 'Macet parah', Ikon: Car },
  jalan_rusak: { label: 'Jalan rusak', Ikon: TriangleExclamationPoint },
  kecelakaan: { label: 'Kecelakaan', Ikon: OctagonExclamationPoint },
};

export const DAFTAR_JENIS = Object.keys(JENIS);

// Kalimat bantahan per jenis ("Sudah surut" di Figma untuk genangan).
export const LABEL_BANTAH = {
  genangan: 'Sudah surut',
  banjir: 'Sudah surut',
  macet_parah: 'Sudah lancar',
  jalan_rusak: 'Sudah diperbaiki',
  kecelakaan: 'Sudah ditangani',
};

// severity backend 1-5 -> label segmen Lapor (Ringan 2, Sedang 3, Berat 5).
export function labelKeparahan(severity) {
  if (severity <= 2) return 'Ringan';
  return severity === 3 ? 'Sedang' : 'Berat';
}

export function IkonJenis({ jenis, size = 16, color, strokeWidth = 2 }) {
  const Ikon = (JENIS[jenis] || JENIS.genangan).Ikon;
  return <Ikon size={size} color={color} strokeWidth={strokeWidth} />;
}
