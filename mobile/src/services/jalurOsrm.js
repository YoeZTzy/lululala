import { dariOsrm, sederhanakan, urlOsrm } from '../utils/jalur';

const BATAS_MS = 10000;

// Jalur mengikuti jalan dari OSRM publik (routing.openstreetmap.de, tanpa key), disederhanakan <= 150 titik.
// Melempar bila gagal, timeout 10 dtk, atau dibatalkan lewat `signal`.
export async function ambilJalur(asal, tujuan, moda, { signal } = {}) {
  const ac = new AbortController();
  const batal = () => ac.abort();
  signal?.addEventListener('abort', batal);
  const jeda = setTimeout(batal, BATAS_MS);
  try {
    const res = await fetch(urlOsrm(asal, tujuan, moda), { signal: ac.signal });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const jalur = dariOsrm(await res.json());
    if (!jalur) throw new Error('Jalur tidak ditemukan');
    return { ...jalur, titik: sederhanakan(jalur.titik) };
  } finally {
    clearTimeout(jeda);
    signal?.removeEventListener('abort', batal);
  }
}
