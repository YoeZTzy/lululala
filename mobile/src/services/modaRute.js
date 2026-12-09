import AsyncStorage from '@react-native-async-storage/async-storage';

// Moda per rute disimpan lokal (backend belum punya field-nya). Awalan cache -> ikut terhapus saat keluar akun.
const AWALAN = '@lululala_cache_moda_';

export function simpanModa(idRute, moda) {
  return AsyncStorage.setItem(`${AWALAN}${idRute}`, moda).catch(() => {});
}

export async function ambilModa(idRute) {
  try {
    return await AsyncStorage.getItem(`${AWALAN}${idRute}`);
  } catch {
    return null;
  }
}

// { [idRute]: moda } untuk rute yang modanya diketahui.
export async function ambilModaBanyak(idRute) {
  try {
    const pasangan = await AsyncStorage.multiGet(idRute.map((id) => `${AWALAN}${id}`));
    return Object.fromEntries(pasangan.filter(([, v]) => v).map(([k, v]) => [k.slice(AWALAN.length), v]));
  } catch {
    return {};
  }
}
