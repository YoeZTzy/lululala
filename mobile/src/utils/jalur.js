// Jalur rute mengikuti jalan (OSRM) dan geometri polyline. Murni, tanpa RN, agar bisa dites di Node.

// Moda perjalanan -> server OSRM routing.openstreetmap.de (publik, tanpa key).
export const MODA = {
  motor: { label: 'Motor', osrm: 'routed-car/route/v1/driving' },
  mobil: { label: 'Mobil', osrm: 'routed-car/route/v1/driving' },
  angkot: { label: 'Angkot/Ojol', osrm: 'routed-car/route/v1/driving' },
  sepeda: { label: 'Sepeda', osrm: 'routed-bike/route/v1/bike' },
  jalan: { label: 'Jalan kaki', osrm: 'routed-foot/route/v1/foot' },
};
export const MAKS_TITIK_JALUR = 150;
const R_BUMI = 6371000;

export function urlOsrm(asal, tujuan, moda) {
  const m = MODA[moda] || MODA.motor;
  return (
    `https://routing.openstreetmap.de/${m.osrm}/${asal.lon},${asal.lat};${tujuan.lon},${tujuan.lat}` +
    '?overview=full&geometries=geojson'
  );
}

// Respons OSRM -> { titik [{lat, lon}], jarakM, durasiS }. Null bila tidak ada rute.
export function dariOsrm(json) {
  const r = json?.code === 'Ok' ? json.routes?.[0] : null;
  const koordinat = r?.geometry?.coordinates;
  if (!Array.isArray(koordinat) || koordinat.length < 2) return null;
  return {
    titik: koordinat.map(([lon, lat]) => ({ lat, lon })),
    jarakM: r.distance,
    durasiS: r.duration,
  };
}

const valid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);

// segments_json (string JSON dari backend) -> [{lat, lon}] dengan >= 2 titik, atau null. Tidak pernah melempar.
export function parseSegments(segmentsJson) {
  if (!segmentsJson) return null;
  try {
    const arr = typeof segmentsJson === 'string' ? JSON.parse(segmentsJson) : segmentsJson;
    if (!Array.isArray(arr)) return null;
    const titik = arr.map((p) => ({ lat: Number(p?.lat), lon: Number(p?.lon) })).filter(valid);
    return titik.length >= 2 ? titik : null;
  } catch {
    return null;
  }
}

// Proyeksi datar lokal (meter) di sekitar `acuan`; cukup akurat untuk skala kota.
function proyektor(acuan) {
  const k = Math.cos((acuan.lat * Math.PI) / 180);
  return (p) => ({
    x: ((p.lon - acuan.lon) * Math.PI * R_BUMI * k) / 180,
    y: ((p.lat - acuan.lat) * Math.PI * R_BUMI) / 180,
  });
}

function jarakKeRuas(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return { jarak: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t };
}

// Douglas-Peucker (iteratif) dengan toleransi `eps` meter. Titik awal & akhir selalu dipertahankan.
function douglasPeucker(xy, eps) {
  const simpan = new Uint8Array(xy.length);
  simpan[0] = simpan[xy.length - 1] = 1;
  const tumpuk = [[0, xy.length - 1]];
  while (tumpuk.length) {
    const [i, j] = tumpuk.pop();
    let maks = -1;
    let idx = -1;
    for (let k = i + 1; k < j; k++) {
      const d = jarakKeRuas(xy[k], xy[i], xy[j]).jarak;
      if (d > maks) {
        maks = d;
        idx = k;
      }
    }
    if (maks > eps) {
      simpan[idx] = 1;
      tumpuk.push([i, idx], [idx, j]);
    }
  }
  return simpan;
}

// Sederhanakan jalur jadi <= maks titik: toleransi dinaikkan bertahap dari 5 m.
export function sederhanakan(titik, maks = MAKS_TITIK_JALUR) {
  if (titik.length <= maks) return titik;
  const xy = titik.map(proyektor(titik[0]));
  for (let eps = 5; ; eps *= 1.5) {
    const simpan = douglasPeucker(xy, eps);
    const hasil = titik.filter((_, i) => simpan[i]);
    if (hasil.length <= maks) return hasil;
  }
}

export function panjangJalur(titik) {
  const xy = titik.map(proyektor(titik[0]));
  let total = 0;
  for (let i = 1; i < xy.length; i++) total += Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y);
  return total;
}

// Posisi titik p sepanjang jalur sebagai fraksi 0..1 (proyeksi ke ruas terdekat).
export function fraksiPadaJalur(p, titik) {
  const proj = proyektor(titik[0]);
  const xy = titik.map(proj);
  const q = proj(p);
  let kumulatif = 0;
  let terbaik = { jarak: Infinity, posisi: 0 };
  for (let i = 1; i < xy.length; i++) {
    const panjang = Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y);
    const { jarak, t } = jarakKeRuas(q, xy[i - 1], xy[i]);
    if (jarak < terbaik.jarak) terbaik = { jarak, posisi: kumulatif + t * panjang };
    kumulatif += panjang;
  }
  return kumulatif ? terbaik.posisi / kumulatif : 0;
}

// Potongan jalur antara fraksi a dan b (0..1), mis. segmen rawan di Detail Rute.
export function potongJalur(titik, a, b) {
  const xy = titik.map(proyektor(titik[0]));
  const ruas = [];
  let total = 0;
  for (let i = 1; i < xy.length; i++) {
    const panjang = Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y);
    ruas.push({ awal: total, panjang });
    total += panjang;
  }
  const titikDi = (f) => {
    const s = f * total;
    const cari = ruas.findIndex((r) => s <= r.awal + r.panjang);
    const i = cari < 0 ? ruas.length - 1 : cari;
    const r = ruas[i];
    const t = r.panjang ? (s - r.awal) / r.panjang : 0;
    return { lat: titik[i].lat + (titik[i + 1].lat - titik[i].lat) * t, lon: titik[i].lon + (titik[i + 1].lon - titik[i].lon) * t };
  };
  const sA = a * total;
  const sB = b * total;
  // Simpul i (1..n-2) berada di posisi ruas[i].awal sepanjang jalur.
  const tengah = titik.filter((_, i) => i > 0 && i < titik.length - 1 && ruas[i].awal > sA && ruas[i].awal < sB);
  return [titikDi(a), ...tengah, titikDi(b)];
}

// "± 7,4 km · ± 18 mnt"
export function ringkasJalur(jarakM, durasiS) {
  const km = (jarakM / 1000).toFixed(jarakM < 10000 ? 1 : 0).replace('.', ',');
  return `± ${km} km · ± ${Math.max(1, Math.round(durasiS / 60))} mnt`;
}

// Fungsi {lat, lon} -> {x, y} yang memuat seluruh jalur ke kotak lebar x tinggi (rasio dijaga, di tengah).
export function kotakProyeksi(titik, lebar, tinggi, bantalan = 0) {
  const k = Math.cos((titik[0].lat * Math.PI) / 180);
  const xs = titik.map((p) => p.lon * k);
  const ys = titik.map((p) => -p.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const skala = Math.min((lebar - 2 * bantalan) / (x1 - x0 || 1e-9), (tinggi - 2 * bantalan) / (y1 - y0 || 1e-9));
  const ox = (lebar - (x1 - x0) * skala) / 2;
  const oy = (tinggi - (y1 - y0) * skala) / 2;
  return (p) => ({ x: ox + (p.lon * k - x0) * skala, y: oy + (-p.lat - y0) * skala });
}
