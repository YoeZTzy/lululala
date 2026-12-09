import ApiService from './ApiService';
import { lengkapiKoordinat, punyaKoordinat } from '../utils/mitra';

// Koordinat destinasi dari detail JejakNusantara, disimpan selama aplikasi hidup.
const KOORDINAT_DESTINASI = new Map();

// Faskes/wisata yang bisa ditaruh di peta (punya koordinat). Dipakai Peta (lapisan) dan pencarian.
export async function muatFaskes() {
  const res = await ApiService.getFaskes();
  return (res.data?.items || []).filter(punyaKoordinat);
}

export async function muatWisata() {
  const res = await ApiService.getDestinasi();
  const items = await lengkapiKoordinat(
    res.data?.items || [],
    async (d) => (await ApiService.getDestinasiDetail(d.id, { includeStory: false })).data?.destinasi,
    { cache: KOORDINAT_DESTINASI }
  );
  return items.filter(punyaKoordinat);
}
