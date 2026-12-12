# Mod Update Tracker

Takip ettiğin modların, mod paketlerinin ve eklentilerin en son ne zaman güncellendiğini gösteren Windows uygulaması. Birçok oyunu ve mod sitesini destekler; arayüz İngilizce ve Türkçedir.

[English README](README.md)

![Takip edilen Minecraft modları](docs/screenshots/list.png)

## Neler yapar

- Takip ettiğin her şey tek tabloda, en yeni güncelleme üstte.
- Son kontrolden beri değişenleri işaretler; arka planda kontrol edip bildirim gönderebilir.
- Sürüm geçmişi, değişiklik notları, eksik bağımlılıklar ve kendi notların.
- Yapımcı takibi, birden çok liste, liste aktarma, CSV ve yedek.
- Minecraft için `mods` klasörünü içe aktarma, güncelleme indirme (geri alınabilir) ve Prism Launcher'a mod paketi gönderme.

## Oyunlar ve kaynaklar

Minecraft, Terraria ve Project Zomboid hazır gelir. **+ Oyun ekle** ile Workshop'u olan Steam oyunlarını ya da Modrinth, CurseForge, Hangar, SpigotMC, Thunderstore, Factorio, Vintage Story, Nexus Mods, mod.io ve GitHub kaynaklarından yararlanan oyunları kullanabilirsin.

API anahtarı yalnız CurseForge, mod.io ve Steam'de adla arama için gerekir. Anahtarlar **Ayarlar** bölümüne girilir.

## Çalıştırma

Windows ve Node.js gerekir.

```
npm install
npm start
npm test
npm run dist
```

`npm run dist` komutu `dist/` klasörüne taşınabilir bir `.exe` üretir. Dosya imzasız olduğu için Windows ilk açılışta uyarabilir.

## Lisans

[MIT](LICENSE). Bu proje, adı geçen oyunlar ve sitelerle bağlantılı değildir.
