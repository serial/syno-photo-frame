# Phase 1 – Ergebnisse der API-Machbarkeitsprüfung

**Datum:** 11.12.2026  
**Testsystem:** Synology Photos über Freigabelink `http://192.168.1.20:5500/mo/sharing/<passphrase>` (DSM 7, Synology Photos, Asset-Version `1760896328`)  
**Testalbum:** „Slideshow“, 10 Einträge (9 iPhone-15-Pro-Live-Photos als HEIC, 1 iPhone-Video als MOV/HEVC)  
**Prüfskript:** `npm run test:synology -- <freigabelink> [passwort]`

**Ergebnis: Abnahmekriterium erfüllt.** Fotos lassen sich zuverlässig über einen eigenen Node.js-Prozess abrufen. Videos laufen inklusive HTTP-Range-Requests, getestet mit Live Photos und einem echten iPhone-Video (siehe „Videos“).

## Ablauf über einen öffentlichen Freigabelink

| Schritt | Request | Ergebnis |
|---|---|---|
| 1. Session | `GET <freigabelink>` (ohne Redirect-Folgen) | HTTP 200 + `Set-Cookie: sharing_sid=…` |
| 2. Album | `POST <base>/webapi/entry.cgi` `api=SYNO.Foto.Browse.Album&method=get&version=2&passphrase=…` | Name, `item_count`, `sharing_info.enable_password` |
| 3. Medien | `POST … api=SYNO.Foto.Browse.Item&method=list&version=1&offset&limit&additional=[…]` | Liste mit `id`, `filename`, `time`, `type` (`photo`/`live`/`video`), `additional` |
| 4. Vorschau | `GET …?api=SYNO.Foto.Thumbnail&method=get&version=2&id&cache_key&type=unit&size=sm\|m\|xl&passphrase` | `image/jpeg` |
| 5. Video | `GET …?api=SYNO.Foto.Streaming&method=streaming&version=2&id&type=item&quality=high&passphrase` | `206 video/mp4` mit `Content-Range` |

`<base>` ist der Pfad bis einschließlich `/mo/sharing`. Bei POST-Requests müssen **alle drei** mitgeschickt werden: der Header `X-SYNO-SHARING: <passphrase>`, der Cookie `sharing_sid` und der Parameter `passphrase`. Bei GET-Requests reichen der Cookie und `passphrase`.

## Videos (Test vom 11.12.2026 mit IMG_0327.MOV)

| | Original | Gestreamt (`video_convert` „high“) |
|---|---|---|
| Codec | HEVC + AAC | **H.264** (High, Level 3.1) + AAC |
| Auflösung | 1920×1080, `orientation` 8 | 720×1280 (bereits gedreht) |
| Größe | 33,1 MB | 20,4 MB |

- `SYNO.Foto.Streaming` liefert die von Synology erzeugte H.264-Fassung, nicht das HEVC-Original. Der Parameter `quality` (high/medium/low) ergab hier immer dieselbe Datei, weil nur „high“ existiert.
- Die Datei hat das QuickTime-Format, die Codec-Infos (`moov`) stehen am Ende. Der Browser holt sie per Range-Request vom Dateiende (`bytes=-200000` geprüft: 206).
- Ergebnis im Browser (Chrome) über den Proxy: `canplay` nach 155 ms, Springen funktioniert, Anzeige im Hochformat. In der Diashow lief das Video vollständig durch, danach ging es automatisch zum nächsten Foto weiter.
- **Wichtig:** Ob Synology die H.264-Fassung erzeugt, hängt von der Einstellung „Videos konvertieren“ in Synology Photos ab. Frisch hochgeladene Videos sind eventuell noch nicht konvertiert. Dann kommt das HEVC-Original, das dieser Chrome nicht abspielen kann (`canPlayType('video/mp4; codecs="hvc1"')` leer), und der Player überspringt das Video beziehungsweise zeigt ein Standbild.
- `additional.resolution` ist bei Videos bereits gedreht, nur `video_meta.resolution_x/y` sind Rohwerte.

## Verfügbare API-Versionen (SYNO.API.Info)

| API | Versionen |
|---|---|
| SYNO.Foto.Browse.Album | 1–5 |
| SYNO.Foto.Browse.Item | 1–6 |
| SYNO.Foto.Thumbnail | 1–2 |
| SYNO.Foto.Download | 1–2 |
| SYNO.Foto.Streaming | 1–2 |
| SYNO.Foto.Sharing.Passphrase | 1 |
| SYNO.Foto.Sharing.Misc | 1–2 |
| SYNO.Core.Sharing.Login | 1 |

## Beobachtungen

- **Session-Cookie ist Pflicht.** Ohne `sharing_sid` kommt Fehler 101 (mit Header) bzw. 119 (ohne Header). Mit ungültigem oder abgelaufenem Cookie kommt Fehler 122. Der Client holt sich dann automatisch eine neue Session und wiederholt den Request einmal. Das ist im Testskript für API-Aufrufe und Vorschaubilder geprüft.
- **Ungültige oder gelöschte Freigabe:** Die Freigabeseite antwortet mit HTTP 404 und setzt kein Cookie.
- **HEIC ist kein Problem:** Die Vorschaubilder liefert Synology immer als JPEG. `xl` hat bei Hochkantfotos 1280×1707, das passt für das Tablet. `m` hat 320×427, `sm` 240×320. Die Größe `preview` ist bei diesen Fotos „broken“ und wird nicht verwendet.
- **Originaldownload (`SYNO.Foto.Download`)** liefert bei dieser Freigabe Fehler 804 (keine Berechtigung, `privacy_type: public-view`). Für den Bilderrahmen wird er nicht gebraucht: Fotos laufen über `xl`, Videos über `Streaming`.
- **Videostream:** Bei `type=unit` oder ohne `type` antwortet `SYNO.Foto.Streaming` mit 404. `type=item&quality=high` liefert das Live-Photo-Video als `video/mp4` und beantwortet Range-Requests korrekt mit 206. Einen `Accept-Ranges`-Header schickt Synology nicht mit, der Proxy ergänzt ihn.
- **Aufnahmezeit:** Das Feld `time` ist die lokale Uhrzeit, kodiert als Unix-Sekunden. Sie wird deshalb ohne Zeitzone ausgegeben.
- **Zeitbedarf:** Session ~200 ms, Medienliste ~90 ms, xl-Vorschaubild ~60 ms im LAN.
- Der Freigabelink enthält den externen Hostnamen (`sharing_info.sharing_link`). Der PhotoFrame nutzt immer die eingetragene, lokale Adresse und folgt keinen Redirects (SSRF-Schutz).

## Wiederverwendung fremder Projekte

Vorhandene Open-Source-Projekte rund um Synology Photos dienten nur zur Orientierung. Der eigentliche Ablauf wurde direkt am Web-Frontend der Synology-Freigabeseite und mit Test-Requests gegen das eigene NAS ermittelt. Aus fremden Projekten wurde **kein Code übernommen**. Es sind daher keine fremden Lizenzhinweise nötig. Der Client (`server/services/synology-client.ts`) ist eigenständig und hat keine Abhängigkeiten außer `fetch` aus Node 22.

## Offen / noch zu prüfen

1. ~~Echte Videodateien~~: erledigt, siehe „Videos“. Auch im Fully-WebView auf dem Tablet laufen Videos automatisch und mit Ton.
2. **Passwortgeschützte Freigaben:** Der Login über `SYNO.Core.Sharing.Login` (Parameter `sharing_id`, `password`) ist eingebaut, aber **noch nicht getestet**.
3. ~~**Session-Laufzeit**~~: erledigt. Wie lange `sharing_sid` gültig bleibt, ist weiterhin nicht gemessen. Im Dauerbetrieb über 9 Tage hat die automatische Erneuerung aber zuverlässig funktioniert, ohne Fehler im Log.
4. Für Alben mit mehr als 500 Einträgen ist die Paginierung implementiert, aber nicht getestet. Das Testalbum hat nur 9 Einträge.
