// Tes util murni (tanpa React Native) dengan test runner bawaan Node: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatJam, keberangkatanBerikutnya, labelHari, labelSisa, parseJam } from '../src/utils/jadwal.js';
import { bboxDariRegion, fraksiPadaRute, formatJarak } from '../src/utils/geo.js';
import { labelHujan } from '../src/utils/cuaca.js';
import { labelWaktuCuaca, relatif } from '../src/utils/waktu.js';
import { petakanGalat422 } from '../src/utils/galatApi.js';
import {
  cariNama,
  cuplikan,
  diLuarCakupan,
  ketRisikoKosong,
  labelCocokKueri,
  lengkapiKoordinat,
  persenKesiapan,
  pilihTanpaKoordinat,
  punyaKoordinat,
  sumberPerluDitandai,
  urlRuteMaps,
} from '../src/utils/mitra.js';
import * as j from '../src/utils/jalur.js';

// ---------- jadwal ----------

test('jadwal: parseJam membaca HH:MM dan menolak jam di luar rentang', () => {
  assert.deepEqual(parseJam('06:45'), { jam: 6, menit: 45 });
  assert.equal(parseJam('24:00'), null);
});

test('jadwal: formatJam menulis jam dua digit dengan titik', () => {
  assert.equal(formatJam('6:05'), '06.05');
});

// Senin 23 Nov 2026 07:00 lokal
const senin = new Date(2026, 10, 23, 7, 0);

test('jadwal: keberangkatanBerikutnya memilih hari ini, besok, atau minggu depan', () => {
  assert.equal(keberangkatanBerikutnya(['sen'], '06:45', senin).getDate(), 30, 'sudah lewat -> Senin depan');
  assert.equal(keberangkatanBerikutnya(['sen', 'sel'], '06:45', senin).getDate(), 24, 'besok Selasa');
  assert.equal(keberangkatanBerikutnya(['sen'], '07:30', senin).getDate(), 23, 'hari ini');
  assert.equal(keberangkatanBerikutnya([], '07:30', senin), null);
});

test('jadwal: labelSisa menampilkan menit, Besok, atau nama hari', () => {
  assert.equal(labelSisa(new Date(2026, 10, 23, 7, 30), senin), '30 menit lagi');
  assert.equal(labelSisa(new Date(2026, 10, 24, 6, 45), senin), 'Besok');
  assert.equal(labelSisa(new Date(2026, 10, 26, 6, 45), senin), 'Kamis');
});

test('jadwal: labelHari meringkas rentang, satu hari, urutan, dan setiap hari', () => {
  assert.equal(labelHari(['sen', 'sel', 'rab', 'kam', 'jum']), 'Sen–Jum');
  assert.equal(labelHari(['sab']), 'Sabtu');
  assert.equal(labelHari(['rab', 'sen']), 'Sen, Rab');
  assert.equal(labelHari(['sen', 'sel', 'rab', 'kam', 'jum', 'sab', 'min']), 'Setiap hari');
});

// ---------- geo ----------

test('geo: fraksiPadaRute memproyeksikan titik ke garis asal–tujuan', () => {
  const a = { lat: -6.9, lon: 107.6 };
  const b = { lat: -6.9, lon: 107.7 };
  assert.equal(fraksiPadaRute({ lat: -6.91, lon: 107.65 }, a, b), 0.5);
  assert.equal(fraksiPadaRute({ lat: -6.9, lon: 107.5 }, a, b), 0);
});

test('geo: bboxDariRegion menghasilkan bbox lon,lat 5 desimal', () => {
  assert.equal(bboxDariRegion({ latitude: -6.9, longitude: 107.6, latitudeDelta: 0.2, longitudeDelta: 0.1 }), '107.55000,-7.00000,107.65000,-6.80000');
});

test('geo: formatJarak membulatkan meter dan kilometer', () => {
  assert.equal(formatJarak(347), '350 m');
  assert.equal(formatJarak(1250), '1,3 km');
});

// ---------- cuaca/waktu ----------

test('cuaca: labelHujan memberi label Cerah dan Hujan lebat', () => {
  assert.equal(labelHujan(0).label, 'Cerah');
  assert.equal(labelHujan(12).label, 'Hujan lebat');
});

test('waktu: relatif menulis menit lalu', () => {
  assert.equal(relatif(new Date(Date.now() - 8 * 60000).toISOString()), '8 mnt lalu');
});

// Kesegaran cuaca: relatif bila <= 3 jam, tanggal bila lebih (jangan klaim kondisi kini).
test('waktu: labelWaktuCuaca relatif bila <= 3 jam, tanggal bila lebih, null bila tidak valid', () => {
  const kini = new Date(2026, 11, 8, 9, 0);
  const iso = (d) => d.toISOString();
  assert.deepEqual(labelWaktuCuaca(iso(new Date(2026, 11, 8, 8, 40)), kini), { basi: false, teks: '20 mnt lalu' });
  assert.deepEqual(labelWaktuCuaca(iso(new Date(2026, 11, 8, 6, 0)), kini), { basi: false, teks: '3 jam lalu' }, 'tepat 3 jam masih segar');
  assert.deepEqual(labelWaktuCuaca(iso(new Date(2026, 11, 8, 5, 59)), kini), { basi: true, teks: '8 Des, 05.59' });
  assert.deepEqual(labelWaktuCuaca(iso(new Date(2026, 10, 22, 6, 5)), kini), { basi: true, teks: '22 Nov, 06.05' });
  assert.equal(labelWaktuCuaca(null, kini), null);
  assert.equal(labelWaktuCuaca('bukan-tanggal', kini), null);
});

// ---------- galatApi 422 ----------

test('galatApi 422: days array yang ditolak backend lama dipetakan ke field days', () => {
  const g1 = petakanGalat422([{ loc: ['body', 'days'], msg: 'Input should be a valid string' }]);
  assert.deepEqual(g1.fields, { days: 'Hari berangkat tidak valid' });
  assert.equal(g1.message, 'Hari berangkat tidak valid.');
});

test('galatApi 422: pesan field yang sama digabung', () => {
  const g2 = petakanGalat422([
    { loc: ['body', 'dest_lat'], msg: 'x' },
    { loc: ['body', 'dest_lon'], msg: 'x' },
  ]);
  assert.equal(g2.message, 'Lokasi tujuan tidak valid.', 'pesan sama digabung');
});

test('galatApi 422: banyak field atau input bukan array memakai pesan umum', () => {
  assert.equal(petakanGalat422([{ loc: ['body', 'name'] }, { loc: ['body', 'days'] }]).message, 'Data belum valid, cek kembali isianmu.');
  assert.equal(petakanGalat422('teks').message, 'Data belum valid, cek kembali isianmu.');
});

test('galatApi 422: pesan Pydantic mentah tidak bocor ke pengguna', () => {
  assert.ok(!/Input should/.test(petakanGalat422([{ loc: ['body', 'aneh'], msg: 'Input should be a valid string' }]).message));
});

// ---------- mitra ----------

const daftarWisata = Array.from({ length: 7 }, (_, i) => ({ id: `d${i}`, lat: i === 1 ? -6.9 : null, lon: i === 1 ? 107.6 : null }));

test('mitra: punyaKoordinat menganggap (0,0) dan null sebagai tanpa koordinat', () => {
  assert.equal(punyaKoordinat({ lat: 0, lon: 0 }), false, 'faskes dari readiness (0,0) = tanpa koordinat');
  assert.equal(punyaKoordinat({ lat: null, lon: null }), false);
  assert.equal(punyaKoordinat({ lat: -6.9, lon: 107.6 }), true);
});

test('mitra: pilihTanpaKoordinat mengambil maks 5 dan melewati yang berkoordinat', () => {
  assert.deepEqual(
    pilihTanpaKoordinat(daftarWisata).map((d) => d.id),
    ['d0', 'd2', 'd3', 'd4', 'd5'],
    'maks 5, yang sudah berkoordinat dilewati'
  );
  assert.deepEqual(pilihTanpaKoordinat(daftarWisata, 2).map((d) => d.id), ['d0', 'd2']);
});

test('mitra: lengkapiKoordinat memakai cache, membatasi permintaan dan paralel, tahan gagal', async () => {
  let aktif = 0;
  let puncak = 0;
  const diminta = [];
  const cache = new Map([['d0', { lat: -6.8, lon: 107.5 }]]);
  const hasil = await lengkapiKoordinat(
    daftarWisata,
    async (d) => {
      diminta.push(d.id);
      aktif += 1;
      puncak = Math.max(puncak, aktif);
      await new Promise((r) => setTimeout(r, 5));
      aktif -= 1;
      if (d.id === 'd3') throw new Error('gagal');
      return { lat: -6.91, lon: 107.61 };
    },
    { cache, paralel: 2 }
  );
  assert.ok(!diminta.includes('d0'), 'koordinat dari cache tidak diminta ulang');
  assert.deepEqual(diminta, ['d2', 'd3', 'd4', 'd5', 'd6'], 'maks 5 permintaan');
  assert.ok(puncak <= 2, 'paralel dibatasi');
  assert.equal(hasil.filter(punyaKoordinat).length, 6, 'd3 gagal tetap tanpa koordinat');
  assert.equal(cache.get('d2').lat, -6.91, 'hasil disimpan ke cache');
});

test('mitra: persenKesiapan memakai skala 0..100 dan membatasi nilai', () => {
  assert.equal(persenKesiapan(84), 84);
  assert.equal(persenKesiapan(1), 1, 'skala 0..100: skor 1 tetap 1, bukan 100');
  assert.equal(persenKesiapan(120), 100);
  assert.equal(persenKesiapan(-5), 0);
  assert.equal(persenKesiapan(null), null);
});

test('mitra: urlRuteMaps membuat tautan arah Google Maps dari posisi ke tujuan', () => {
  assert.equal(
    urlRuteMaps({ lat: -6.9, lon: 107.6 }, { lat: -6.8, lon: 107.5 }),
    'https://www.google.com/maps/dir/?api=1&origin=-6.8,107.5&destination=-6.9,107.6&travelmode=driving'
  );
});

test('mitra: cuplikan memotong teks panjang dengan elipsis', () => {
  assert.equal(cuplikan('a b c', 140), 'a b c');
  assert.ok(cuplikan('kata '.repeat(60), 40).endsWith('…'));
});

// ---------- cakupan ----------

// Cakupan pemantauan jalan: 15 km dari pusat Kota Bandung.
const coblong = { lat: -6.8856, lon: 107.6137 };
const pangalengan = { lat: -7.1789, lon: 107.5714 };

test('cakupan: diLuarCakupan memakai radius 15 km dari pusat Bandung', () => {
  assert.equal(diLuarCakupan(coblong), false);
  assert.equal(diLuarCakupan(pangalengan), true);
  assert.equal(diLuarCakupan({ lat: 0, lon: 0 }), false, 'tanpa koordinat bukan "di luar cakupan"');
});

test('cakupan: ketRisikoKosong menjelaskan alasan risiko kosong', () => {
  assert.equal(ketRisikoKosong(pangalengan), 'Di luar cakupan pemantauan jalan Kota Bandung');
  assert.equal(ketRisikoKosong(coblong), 'Risiko perjalanan dinilai saat dibuka');
});

// ---------- BannerSumber ----------

// BannerSumber: hanya fallback, atau cache lebih tua dari 10 menit.
test('BannerSumber: ditandai hanya bila fallback atau cache lebih tua dari 10 menit', () => {
  const kini = new Date('2026-12-08T09:00:00Z');
  const tanda = (data, ekstra = {}) => sumberPerluDitandai({ data, fromCache: false, cachedAt: null, ...ekstra }, kini);
  assert.equal(tanda({ source_status: 'live' }), false);
  assert.equal(tanda({ source_status: 'fallback' }), true);
  assert.equal(tanda({ source_status: 'cached', cached_at: '2026-12-08T08:55:00Z' }), false, 'cache 5 mnt');
  assert.equal(tanda({ source_status: 'cached', cached_at: '2026-12-08T08:45:00Z' }), true, 'cache 15 mnt');
  assert.equal(tanda({ source_status: 'cached' }), false, 'tanpa cached_at');
  assert.equal(tanda({ source_status: 'live' }, { fromCache: true, cachedAt: '2026-12-08T07:00:00Z' }), true, 'offline lama');
  assert.equal(tanda({ source_status: 'live' }, { fromCache: true, cachedAt: '2026-12-08T08:58:00Z' }), false, 'offline baru');
  assert.equal(sumberPerluDitandai(null, kini), false);
});

// ---------- pencarian ----------

// Pencarian lokal di Peta.
test('pencarian: cariNama mencocokkan tanpa beda huruf besar dan aksen, awal nama dulu, dengan batas', () => {
  const daftar = [{ nama: 'RSUD Kota Bandung' }, { nama: 'Puskesmas Dago' }, { nama: 'Taman Dago Pakar' }, { nama: 'Gedung Saté' }];
  assert.deepEqual(cariNama(daftar, 'dago').map((x) => x.nama), ['Puskesmas Dago', 'Taman Dago Pakar']);
  assert.deepEqual(cariNama(daftar, 'TAMAN').map((x) => x.nama), ['Taman Dago Pakar'], 'awal nama dulu, tanpa beda huruf besar');
  assert.deepEqual(cariNama(daftar, 'sate').map((x) => x.nama), ['Gedung Saté'], 'tanpa beda aksen');
  assert.deepEqual(cariNama(daftar, '  '), []);
  assert.equal(cariNama(daftar, 'a', 2).length, 2);
});

// ---------- geocode ----------

// Saringan hasil geocode: label harus memuat kata kueri (>= 3 huruf).
test('geocode: labelCocokKueri mensyaratkan kata kueri >= 3 huruf ada di label', () => {
  assert.equal(labelCocokKueri('Jl. Pemuda · Kauman', 'zzzqqq'), false);
  assert.equal(labelCocokKueri('Jl. Ir. H. Juanda · Coblong', 'jalan juanda'), true);
  assert.equal(labelCocokKueri('Jl. Cihampelas · Cipaganti', 'CIHAMPELAS 12'), true);
  assert.equal(labelCocokKueri('Jl. Asia Afrika · Braga', 'jl a'), false, 'kata < 3 huruf tidak dihitung');
  assert.equal(labelCocokKueri('Jl. Setiabudhi', 'setiabudhí'), true, 'tanpa beda aksen');
});

// ---------- jalur ----------

// Jalur berbentuk L: 1 km ke timur lalu 1 km ke utara.
const L = [{ lat: -6.9, lon: 107.6 }, { lat: -6.9, lon: 107.60906 }, { lat: -6.89096, lon: 107.60906 }];

test('jalur: parseSegments membaca segments_json dan menolak data rusak', () => {
  assert.deepEqual(j.parseSegments('[{"lat":-6.9,"lon":107.6},{"lat":-6.89,"lon":107.61}]'), [
    { lat: -6.9, lon: 107.6 },
    { lat: -6.89, lon: 107.61 },
  ]);
  assert.equal(j.parseSegments(null), null);
  assert.equal(j.parseSegments(''), null);
  assert.equal(j.parseSegments('bukan json'), null, 'JSON rusak tidak melempar');
  assert.equal(j.parseSegments('[{"lat":-6.9,"lon":107.6}]'), null, 'kurang dari 2 titik');
  assert.equal(j.parseSegments('{"lat":1}'), null);
  assert.equal(j.parseSegments('[{"lat":-6.9,"lon":107.6},{"lat":"x"},{"lat":-6.8,"lon":107.7}]').length, 2, 'titik rusak dibuang');
});

test('jalur: sederhanakan memangkas ke <= 150 titik dengan ujung tetap', () => {
  // Jalur zig-zag 1000 titik (~10 km) -> <= 150 titik, awal & akhir tetap.
  const panjang = Array.from({ length: 1000 }, (_, i) => ({ lat: -6.95 + i * 0.0001, lon: 107.6 + (i % 20 < 10 ? i % 10 : 10 - (i % 10)) * 0.0002 }));
  const ringkas = j.sederhanakan(panjang);
  assert.ok(ringkas.length <= 150 && ringkas.length >= 2, `panjang ${ringkas.length}`);
  assert.deepEqual(ringkas[0], panjang[0]);
  assert.deepEqual(ringkas[ringkas.length - 1], panjang[999]);
});

test('jalur: sederhanakan membiarkan jalur pendek dan meringkas garis lurus ke ujungnya', () => {
  const pendek = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }];
  assert.equal(j.sederhanakan(pendek), pendek, 'jalur pendek tidak diubah');
  // Garis lurus dengan titik-titik di tengah -> cukup ujungnya.
  const lurus = Array.from({ length: 300 }, (_, i) => ({ lat: -6.9, lon: 107.6 + i * 0.0001 }));
  assert.equal(j.sederhanakan(lurus).length, 2);
});

test('jalur: panjangJalur dan fraksiPadaJalur pada jalur berbentuk L', () => {
  assert.ok(Math.abs(j.panjangJalur(L) - 2000) < 10);
  assert.ok(Math.abs(j.fraksiPadaJalur({ lat: -6.9, lon: 107.60906 }, L) - 0.5) < 0.01, 'tikungan di tengah');
  assert.ok(j.fraksiPadaJalur({ lat: -6.8908, lon: 107.6092 }, L) > 0.95, 'dekat ujung');
});

test('jalur: potongJalur mengambil bagian jalur antara dua fraksi', () => {
  const potong = j.potongJalur(L, 0.25, 0.75);
  assert.equal(potong.length, 3, 'awal, tikungan, akhir');
  assert.ok(Math.abs(potong[0].lon - 107.60453) < 1e-4 && Math.abs(potong[2].lat - -6.89548) < 1e-4);
  assert.equal(j.potongJalur(L, 0, 1).length, 3);
});

test('jalur: ringkasJalur menulis jarak dan durasi perkiraan', () => {
  assert.equal(j.ringkasJalur(7432, 1080), '± 7,4 km · ± 18 mnt');
  assert.equal(j.ringkasJalur(12600, 20), '± 13 km · ± 1 mnt');
});

test('jalur: urlOsrm memilih profil sesuai moda, mobil untuk moda tak dikenal', () => {
  assert.ok(j.urlOsrm({ lat: -6.9, lon: 107.6 }, { lat: -6.8, lon: 107.7 }, 'sepeda').includes('routed-bike/route/v1/bike/107.6,-6.9;107.7,-6.8?'));
  assert.ok(j.urlOsrm({ lat: 0, lon: 0 }, { lat: 1, lon: 1 }, 'tak-dikenal').includes('routed-car'));
});

test('jalur: dariOsrm membaca respons OSRM dan null bila tanpa rute', () => {
  const osrm = j.dariOsrm({ code: 'Ok', routes: [{ distance: 8627, duration: 662, geometry: { coordinates: [[107.66, -6.91], [107.61, -6.89]] } }] });
  assert.deepEqual(osrm.titik[0], { lat: -6.91, lon: 107.66 });
  assert.equal(osrm.jarakM, 8627);
  assert.equal(j.dariOsrm({ code: 'NoRoute' }), null);
});

test('jalur: kotakProyeksi memetakan jalur ke kotak gambar dengan padding', () => {
  const proj = j.kotakProyeksi(L, 200, 60, 10);
  const a = proj(L[0]);
  const c = proj(L[2]);
  assert.ok(Math.abs(c.y - 10) < 0.01 && Math.abs(a.y - 50) < 0.01, 'tinggi memenuhi kotak');
  assert.ok(Math.abs((a.x + proj(L[1]).x) / 2 - 100) < 0.01, 'lebar jalur di tengah kotak');
});
