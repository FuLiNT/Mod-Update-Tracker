'use strict';

const tr = {
  'app.title': 'Mod Güncelleme Takipçisi',
  'search.placeholder': 'Mod ve modpack ara...',
  'search.add': 'Ekle',
  'search.tracked': 'Takipte',
  'search.label': 'Ara',
  'refresh.busy': 'Yenileniyor...',
  'search.button': 'Ara',
  'search.noResults': 'Sonuç bulunamadı.',
  'kind.mod': 'Mod',
  'kind.modpack': 'Modpack',
  'filter.all': 'Tümü',
  'column.name': 'Ad',
  'column.type': 'Tür',
  'column.source': 'Kaynak',
  'column.lastUpdate': 'Son güncelleme',
  'column.version': 'Sürüm',
  'column.minecraft': 'Minecraft',
  'column.channel': 'Kanal',
  'channel.release': 'Kararlı',
  'channel.beta': 'Beta',
  'channel.alpha': 'Alfa',
  'row.noReleases': 'Sürüm bulunamadı',
  'row.remove': 'Kaldır',
  'refresh.button': 'Yenile',
  'refresh.lastChecked': 'Son kontrol: {time}',
  'refresh.never': 'Hiç kontrol edilmedi',
  'settings.title': 'Ayarlar',
  'settings.language': 'Dil',
  'settings.curseforgeKey': 'CurseForge API anahtarı',
  'settings.curseforgeHelp': 'CurseForge kayıtlarını takip etmek için ücretsiz bir CurseForge API anahtarı gerekir. Anahtarı console.curseforge.com adresinden isteyebilirsiniz.',
  'settings.save': 'Kaydet',
  'error.NETWORK': 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.',
  'error.NOT_FOUND': 'İstenen öğe bulunamadı.',
  'error.NO_API_KEY': 'CurseForge API anahtarı gerekli. Ayarlar bölümünden ekleyin.',
  'error.INVALID_KEY': 'CurseForge API anahtarı geçersiz.',
  'error.RATE_LIMITED': 'Çok fazla istek gönderildi. Lütfen daha sonra tekrar deneyin.',
  'error.UNKNOWN': 'Bir şeyler ters gitti. Lütfen tekrar deneyin.',
  'empty.list': 'Henüz hiçbir şeyi takip etmiyorsunuz. Mod veya modpack eklemek için arama yapın.',
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = tr;
} else {
  (globalThis.ModTrackerLocales = globalThis.ModTrackerLocales || {}).tr = tr;
}
