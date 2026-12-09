import AsyncStorage from '@react-native-async-storage/async-storage';
import { PESAN_422_UMUM, petakanGalat422 } from '../utils/galatApi';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'https://lululala.stei.fun/api';

const REQUEST_TIMEOUT_MS = 10000;

export class ApiError extends Error {
  constructor(message, status = 0, isNetworkError = false, fields = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isNetworkError = isNetworkError;
    this.fields = fields; // 422: { namaField: 'pesan Indonesia' }
  }
}

// Detail bawaan FastAPI/Starlette (Inggris) -> pesan Indonesia. Detail buatan backend sudah berbahasa Indonesia.
const DETAIL_BAWAAN = {
  'Not Found': 'Fitur ini belum tersedia di server. Coba lagi nanti.',
  'Method Not Allowed': 'Fitur ini belum tersedia di server. Coba lagi nanti.',
  'Internal Server Error': 'Server sedang bermasalah. Coba lagi sebentar lagi.',
  'There was an error parsing the body': 'Data yang dikirim tidak terbaca. Coba lagi.',
};

// Dipanggil saat server menolak token (401) pada permintaan yang membawa token: AuthContext memasang signOut di sini.
let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

// `signal` (opsional) membatalkan permintaan dari luar, mis. peta yang sudah digeser lagi.
// `base`/`timeout` dipakai layanan integrasi mitra (URL lain, batas waktu lebih longgar).
async function request(
  path,
  { method = 'GET', body, token, headers = {}, signal, base = API_BASE_URL, timeout = REQUEST_TIMEOUT_MS } = {}
) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  const batal = () => controller.abort();
  signal?.addEventListener('abort', batal);

  const reqHeaders = {
    Accept: 'application/json',
    ...headers,
  };
  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: reqHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const text = await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }

    if (!response.ok) {
      if (response.status === 401 && token && onUnauthorized) {
        onUnauthorized();
        throw new ApiError('Sesi berakhir. Silakan masuk lagi.', 401, false);
      }
      // Batas laju gateway Nginx membalas 503 berupa halaman HTML, bukan JSON.
      if (response.status === 503 && !data?.detail) {
        throw new ApiError('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.', 503, false);
      }
      if (response.status === 422) {
        const { fields, message } = petakanGalat422(data?.detail);
        throw new ApiError(message, 422, false, fields);
      }
      const detail =
        (data && (data.detail || data.message)) ||
        (response.status === 404
          ? 'Data tidak ditemukan.'
          : response.status === 429
            ? 'Terlalu banyak permintaan. Coba beberapa saat lagi.'
            : `Permintaan gagal (HTTP ${response.status}).`);
      const readableDetail = Array.isArray(detail)
        ? PESAN_422_UMUM
        : DETAIL_BAWAAN[String(detail)] ||
          (response.status >= 500 ? 'Server sedang bermasalah. Coba lagi sebentar lagi.' : String(detail));
      throw new ApiError(readableDetail, response.status, false);
    }

    return data;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (signal?.aborted) {
      throw new ApiError('Permintaan dibatalkan.', 0, false);
    }
    if (err && err.name === 'AbortError') {
      throw new ApiError(
        'Server terlalu lama merespons. Coba lagi sebentar lagi.',
        0,
        true
      );
    }
    throw new ApiError(
      'Tidak bisa terhubung. Periksa koneksi internetmu.',
      0,
      true
    );
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', batal);
  }
}

const AWALAN_CACHE = '@lululala_cache_';
// Naik tiap cache dikosongkan (keluar akun): respons sesi lama yang masih di jalan tidak menulis ulang cache.
let generasiCache = 0;

async function saveCache(cacheKey, data, generasi) {
  if (generasi !== generasiCache) return;
  try {
    const payload = JSON.stringify({ data, cachedAt: new Date().toISOString() });
    await AsyncStorage.setItem(`${AWALAN_CACHE}${cacheKey}`, payload);
  } catch {
    // Abaikan kegagalan penulisan cache agar aplikasi tidak crash
  }
}

async function loadCache(cacheKey) {
  try {
    const raw = await AsyncStorage.getItem(`${AWALAN_CACHE}${cacheKey}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function fetchWithCache(cacheKey, fetcher) {
  const generasi = generasiCache;
  try {
    const data = await fetcher();
    await saveCache(cacheKey, data, generasi);
    return { data, fromCache: false, cachedAt: null, error: null };
  } catch (err) {
    const cached = await loadCache(cacheKey);
    if (cached && cached.data !== undefined) {
      return {
        data: cached.data,
        fromCache: true,
        cachedAt: cached.cachedAt,
        error: err.message || 'Menampilkan data terakhir (mode offline).',
      };
    }
    throw err;
  }
}

const ApiService = {
  baseUrl: API_BASE_URL,

  async healthCheck() {
    const started = Date.now();
    const data = await request('/health');
    return { ...data, latencyMs: Date.now() - started };
  },

  // IAM / Auth
  login(email, password) {
    return request('/auth/login', {
      method: 'POST',
      body: { email: email.trim().toLowerCase(), password },
    });
  },

  register(name, email, password) {
    return request('/auth/register', {
      method: 'POST',
      body: { name: name.trim(), email: email.trim().toLowerCase(), password },
    });
  },

  // GET /api/me = profil + stats {reports, votes, commutes}.
  // shortcut: server yang belum diperbarui tidak punya /me (404) -> profil dari /auth/me tanpa stats; hapus setelah deploy.
  async getMe(token) {
    try {
      return await request('/me', { token });
    } catch (err) {
      if (err.status !== 404) throw err;
      return request('/auth/me', { token });
    }
  },

  // Monitoring
  getSummary() {
    return fetchWithCache('summary', () => request('/summary'));
  },

  getHazards(bbox, { signal } = {}) {
    const qs = bbox ? `?bbox=${encodeURIComponent(bbox)}` : '';
    return fetchWithCache('hazards', () => request(`/hazards${qs}`, { signal }));
  },

  getHazard(token, hazardId) {
    return request(`/hazards/${hazardId}`, { token });
  },

  // Disaring is_mine juga di app: backend lama mengabaikan ?mine=true dan mengembalikan laporan semua warga.
  async getMyReports(token) {
    const hasil = await fetchWithCache('my_reports', () => request('/reports?mine=true', { token }));
    const items = (hasil.data?.items || []).filter((r) => r.is_mine);
    return { ...hasil, data: { ...hasil.data, items, total: items.length } };
  },

  getReports(token, bbox, { signal } = {}) {
    const qs = bbox ? `?bbox=${encodeURIComponent(bbox)}` : '';
    return fetchWithCache('reports', () => request(`/reports${qs}`, { token, signal }));
  },

  createReport(token, payload) {
    return request('/reports', { method: 'POST', token, body: payload });
  },

  confirmReport(token, reportId) {
    return request(`/reports/${reportId}/confirmations`, { method: 'POST', token });
  },

  disputeReport(token, reportId) {
    return request(`/reports/${reportId}/disputes`, { method: 'POST', token });
  },

  // Risk & Commutes
  getCommutes(token, { includeRisk = false } = {}) {
    const qs = includeRisk ? '?include_risk=true' : '';
    return fetchWithCache(`commutes${qs ? '_risk' : ''}`, () => request(`/commutes${qs}`, { token }));
  },

  createCommute(token, payload) {
    return request('/commutes', { method: 'POST', token, body: payload });
  },

  updateCommute(token, commuteId, payload) {
    return request(`/commutes/${commuteId}`, { method: 'PUT', token, body: payload });
  },

  deleteCommute(token, commuteId) {
    return request(`/commutes/${commuteId}`, { method: 'DELETE', token });
  },

  getCommuteRisk(token, commuteId) {
    return request(`/commutes/${commuteId}/risk`, { token });
  },

  getAlerts(token) {
    return fetchWithCache('alerts', () => request('/alerts', { token }));
  },

  // Hapus semua cache offline (@lululala_cache_*), termasuk key yang tidak terdaftar di sini.
  async clearOfflineCache() {
    generasiCache += 1;
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(AWALAN_CACHE));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  },
};

// ---------------------------------------------------------------------------
// Layanan integrasi Lululala (SetaraSehat + JejakNusantara). Key mitra disimpan di server
// integrasi, bukan di aplikasi. URL dari env: EXPO_PUBLIC_INTEGRATION_URL (sudah berakhiran /integration).
// Tiap respons membawa source_status ("live" | "cached" | "fallback") dan message.
// ---------------------------------------------------------------------------
export const INTEGRATION_URL = (process.env.EXPO_PUBLIC_INTEGRATION_URL || '').replace(/\/+$/, '');
const INTEGRATION_TIMEOUT_MS = 15000;
export const PESAN_MITRA_BELUM_ADA = 'Layanan mitra belum dikonfigurasi.';

function qsDari(params) {
  const isi = Object.entries(params)
    .filter(([, v]) => v != null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return isi.length ? `?${isi.join('&')}` : '';
}

async function requestIntegrasi(path) {
  try {
    return await request(path, { base: INTEGRATION_URL, timeout: INTEGRATION_TIMEOUT_MS });
  } catch (err) {
    if (err.isNetworkError) {
      throw new ApiError('Layanan mitra tidak bisa dihubungi atau terlalu lama merespons. Coba lagi.', 0, true);
    }
    throw err;
  }
}

// Hasil sama dengan fetchWithCache: { data, fromCache, cachedAt, error }.
function muatMitra(cacheKey, path) {
  if (!INTEGRATION_URL) return Promise.reject(new ApiError(PESAN_MITRA_BELUM_ADA, 0, false));
  return fetchWithCache(`mitra_${cacheKey}`, () => requestIntegrasi(path));
}

Object.assign(ApiService, {
  getFaskes({ lat, lon, includeRisk = false, riskLimit } = {}) {
    const qs = qsDari({ lat, lon, include_risk: includeRisk || null, risk_limit: includeRisk ? riskLimit : null });
    return muatMitra(`faskes${includeRisk ? '_risiko' : ''}`, `/faskes${qs}`);
  },

  getFaskesDetail(id, { fromLat, fromLon } = {}) {
    const qs = qsDari({ from_lat: fromLat, from_lon: fromLon });
    return muatMitra(`faskes_${id}`, `/faskes/${encodeURIComponent(id)}${qs}`);
  },

  getDestinasi({ lat, lon } = {}) {
    return muatMitra('destinasi', `/destinasi${qsDari({ lat, lon })}`);
  },

  getDestinasiDetail(id, { fromLat, fromLon, includeStory = true } = {}) {
    const qs = qsDari({ from_lat: fromLat, from_lon: fromLon, include_story: includeStory || null });
    return muatMitra(`destinasi_${id}${includeStory ? '_cerita' : ''}`, `/destinasi/${encodeURIComponent(id)}${qs}`);
  },

  getCerita(id) {
    return muatMitra(`cerita_${id}`, `/cerita/${encodeURIComponent(id)}`);
  },

  getRingkasanKota() {
    return muatMitra('ringkasan_kota', '/ringkasan-kota');
  },
});

export default ApiService;
