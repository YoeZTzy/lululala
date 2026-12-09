// Dasar konfigurasi tetap app.json. Key Google Maps hanya dari env (EAS env / shell), jangan ditulis di repo.
module.exports = ({ config }) => {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    console.warn('[app.config] GOOGLE_MAPS_API_KEY kosong: peta di APK Android akan tampil kosong.');
  }
  return {
    ...config,
    android: {
      ...config.android,
      config: {
        ...config.android?.config,
        ...(apiKey ? { googleMaps: { apiKey } } : {}),
      },
    },
  };
};
