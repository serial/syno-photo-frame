# Syno Photo Frame – Synology Photos als Diashow im Browser

Liest freigegebene Alben aus **Synology Photos** über ihren Freigabelink ein und spielt Fotos und Videos im Browser als Vollbild-Diashow ab, nach eigenen Einstellungen. Ein kleiner Node.js-Dienst im lokalen Netz erledigt das, ohne Cloud, ohne Kopie des Albums und ohne Datenbank.

**Warum es das gibt:** Öffnet man einen Freigabelink von Synology Photos im Browser, gibt es dort zwar auch eine Diashow. Sie startet aber erst auf Knopfdruck, und Tempo, Übergänge und Ähnliches lassen sich nicht einstellen. Für einen Bilderrahmen, der von selbst läuft, reicht das nicht. Nur deshalb ist dieses Projekt entstanden.

*Unabhängiges Projekt, nicht mit Synology Inc. verbunden ([Marken](#marken)).*

## Die Idee: vom Handy an die Wand, ohne Zwischenschritt

Wer ein Synology-NAS hat, sichert seine Handyfotos meist schon mit der App **Synology Photos**. Die Fotos landen automatisch auf dem NAS, im eigenen Netz und ohne Cloud-Abo. Syno Photo Frame setzt genau dort an und macht daraus einen digitalen Bilderrahmen, ohne dass jemand Fotos kopieren, exportieren oder hochladen muss:

1. **Fotografieren.** Die Synology-Photos-App sichert neue Fotos vom Handy automatisch aufs NAS.
2. **Ins Album bringen.** Entweder Fotos von Hand einem Album hinzufügen, oder ein bedingtes Album mit Ordnerfilter füllt sich ganz von selbst ([Zwei Albumarten](#zwei-albumarten)).
3. **Einmal freigeben.** Für das Album einen Freigabelink anlegen und ihn einmal in `/admin` einfügen.
4. **Fertig.** Der Bilderrahmen holt sich neue Fotos selbst, alle 15 Minuten oder auf Knopfdruck. Was aus dem Album fliegt, verschwindet auch vom Rahmen.

Damit bleibt die Pflege da, wo sie ohnehin passiert: in Synology Photos. Der Rahmen bekommt nur einen Lesezugriff auf das freigegebene Album, keinen DSM-Benutzer und keinen Zugriff auf andere Ordner. Mehrere Haushaltsmitglieder können in dasselbe Album sammeln, und wer mehrere Alben freigibt, mischt sie in einer Diashow.

**BeeStation:** Die BeeStation stammt ebenfalls von Synology und hat mit BeePhotos eine eigene Fotoverwaltung mit Freigabelinks. Ob diese Links dieselbe Schnittstelle nutzen und mit dem Bilderrahmen funktionieren, ist noch nicht geprüft (siehe [Mögliche Erweiterungen](#offene-punkte-und-mögliche-erweiterungen)).

## Ansicht

![Bilderrahmen: Vollbild-Diashow mit Uhrzeit, Datum und Aufnahmeort, Hochkantbild mit unscharfem Rand](docs/screenshots/player.png)

<p>
  <img src="docs/screenshots/admin-alben.png" width="49%" alt="Administration: Live-Vorschau im Bilderrahmen, NAS-Adresse und mehrere Alben mit Status">
  <img src="docs/screenshots/admin-einstellungen.png" width="49%" alt="Administration: Anzeigedauer, Reihenfolge, Übergangseffekte und Ken-Burns-Effekt">
</p>

Oben der Bilderrahmen unter `/player`, darunter die Administration unter `/admin` mit Alben, Wiedergabe und Übergängen. Die Aufnahmen stammen aus dem Demo-Modus (`npm run demo`) und zeigen erzeugte Grafiken statt Fotos.

Ein kurzer Rundgang im Video, erst der Bilderrahmen mit Hoch- und Querformat, dann die Administration:

https://github.com/user-attachments/assets/f3c4e990-350d-4162-8d88-2b28024f1940

## Inhalt

- [Die Idee](#die-idee-vom-handy-an-die-wand-ohne-zwischenschritt)
- [Funktionen](#funktionen)
- [Was ist neu](#was-ist-neu)
- [Was die Installation bereitstellt](#was-die-installation-bereitstellt)
- [Installation](#installation)
  - [Weg A: Installationsskript](#weg-a-installationsskript)
  - [Weg B: Manuell](#weg-b-manuell)
  - [Erste Einrichtung](#erste-einrichtung)
- [Alben in Synology Photos vorbereiten](#alben-in-synology-photos-vorbereiten)
- [Betrieb](#betrieb)
  - [Update](#update)
  - [Große Alben und Arbeitsspeicher](#große-alben-und-arbeitsspeicher)
  - [Admin-Passwort ändern](#admin-passwort-ändern)
- [Fully Kiosk](#fully-kiosk)
- [Konfiguration](#konfiguration)
  - [Fotos zwischenspeichern](#fotos-zwischenspeichern)
  - [Uhrzeit und Zeitzone](#uhrzeit-und-zeitzone)
  - [Layouts der Einblendungen](#layouts-der-einblendungen)
- [Architektur](#architektur)
  - [Sicherheit](#sicherheit)
- [Entwicklung](#entwicklung)
- [Herkunft der Synology-Schnittstelle](#herkunft-der-synology-schnittstelle)
- [Offene Punkte und mögliche Erweiterungen](#offene-punkte-und-mögliche-erweiterungen)
- [Lizenz](#lizenz)

## Funktionen

- **Alben über den Freigabelink:** Link aus Synology Photos einfügen, fertig. Neue Fotos im Album erscheinen automatisch, entfernte verschwinden.
- **Mehrere Alben gleichzeitig:** Alle Fotos laufen in einer gemeinsamen Diashow, doppelte Fotos erscheinen nur einmal, einzelne Alben lassen sich pausieren.
- **Diashow nach Wunsch:** Anzeigedauer 5–600 s, Reihenfolge zufällig, wie im Album oder nach Datum, Übergänge (Überblenden, über Schwarz, Schieben, Zoom, zufällig, ohne) mit eigener Dauer, optional Ken-Burns-Effekt.
- **Saubere Darstellung:** Hochkantfotos mit unscharfem Hintergrund, Fotos und Videos gemischt, Vorladen ohne schwarze Zwischenbilder, optional Uhrzeit, Datum und Albumname sowie ein dezenter Countdown bis zum nächsten Foto (Linie, Ring oder Sekunden).
- **Vier Layouts für Uhr und Fotoinfos:** Dezent, Große Uhr, Mittig oder Infoleiste, jeweils in drei Größen ([Beispiele](#layouts-der-einblendungen)).
- **Nachtruhe (optional):** Zu festen Zeiten pausiert die Diashow und der Bildschirm wird schwarz, auf Wunsch mit gedimmter Uhr. Standardmäßig aus. Die Hintergrundbeleuchtung bleibt an, sie lässt sich nur am Gerät selbst abschalten.
- **Administration im Browser:** Mit Passwortschutz und Live-Vorschau. Einstellungen greifen ohne Neustart.
- **Debug-Infos auf dem Gerät:** Auf Wunsch zeigt der Bilderrahmen oben links, ob er nach einem Neustart an der alten Stelle weitergemacht hat, die aktuelle Position und wann sie zuletzt gespeichert wurde.
- **Nur im lokalen Netz:** Das NAS wird ausschließlich über seine lokale IP angesprochen. Kein Cloud-Dienst, kein CDN, keine Datenbank, kein Docker.

## Was ist neu

Die wichtigsten Änderungen je Version, zum Aufklappen. Alle Einzelheiten stehen in [`CHANGELOG.md`](CHANGELOG.md). Die installierte Version zeigt `/admin` unter System.

<details open>
<summary><strong>1.4.1</strong> – Große Alben (24.12.2026)</summary>

- Mehr als etwa 125.000 Fotos lassen das Einlesen nicht mehr abbrechen
- Die Fotoliste geht komprimiert an den Bilderrahmen, das hilft bei schwachem WLAN
- Richtwerte zu [großen Alben und Arbeitsspeicher](#große-alben-und-arbeitsspeicher)

</details>

<details>
<summary><strong>1.4.0</strong> – Neue Layouts (23.12.2026)</summary>

- Drei neue [Layouts für die Einblendungen](#layouts-der-einblendungen): Große Uhr, Mittig und Infoleiste
- Größe der Einblendungen wählbar: Klein, Mittel oder Groß

</details>

<details>
<summary><strong>1.3.1</strong> – Uhrzeit vom Server (23.12.2026)</summary>

- Nachtruhe, Uhr und Datum richten sich nach Uhr und [Zeitzone des Servers](#uhrzeit-und-zeitzone)
- Geänderte Einstellungen kommen nach höchstens etwa 15 Sekunden auf dem Bilderrahmen an
- Nach einem Update auf dem Server lädt sich der Bilderrahmen selbst neu

</details>

<details>
<summary><strong>1.3.0</strong> – Nachtruhe (23.12.2026)</summary>

- Optionale Nachtruhe: schwarzer Bildschirm zu festen Zeiten, auf Wunsch mit gedimmter Uhr
- Automatische Tests auf GitHub bei jedem Push auf `main` und bei Pull Requests

</details>

<details>
<summary><strong>1.2.1</strong> – Update-Skript repariert (21.12.2026)</summary>

- `deploy/update.sh` bricht beim Sichern der Einstellungen nicht mehr ab

</details>

<details>
<summary><strong>1.2.0</strong> – Bild-Cache und Demo (21.12.2026)</summary>

- Bild-Cache verständlicher erklärt und auf JPEG beschränkt
- Neue Demo-Motive in Hoch- und Querformat, Video in der README

</details>

<details>
<summary><strong>1.1.0</strong> – Countdown und Debug-Infos (21.12.2026)</summary>

- Countdown bis zum nächsten Foto als Linie, Ring oder Sekunden
- Debug-Infos auf dem Bilderrahmen

</details>

<details>
<summary><strong>1.0.0</strong> – Erste öffentliche Version (20.12.2026)</summary>

- Alben über Freigabelinks, Übergänge, Videos, Einblendungen und Administration mit Live-Vorschau
- Installations- und Update-Skript für Ubuntu

</details>

## Was die Installation bereitstellt

Ein einziger Dienst auf Port 3080 liefert im Hintergrund die API und im Browser die Anwendung mit Bilderrahmen und Administration.

| Teil | Adresse | Aufgabe |
|---|---|---|
| **Server mit API** (im Hintergrund) | `http://<server>:3080/api/…` | Spricht mit Synology Photos über die Freigabelinks, hält die Fotoliste aktuell, liefert Bilder und Videos an den Browser aus, speichert die Einstellungen |
| **Bilderrahmen** (Browser) | `http://<server>:3080/player` | Die Vollbild-Diashow. Läuft in jedem aktuellen Browser, z. B. auf Tablet, Fernseher oder altem Laptop |
| **Administration** (Browser) | `http://<server>:3080/admin` | Alben, Wiedergabe, Übergänge und Einblendungen einstellen, mit Live-Vorschau |

`<server>` steht für die IP-Adresse oder den Namen des Rechners, auf dem der Dienst läuft. Auf dem Anzeigegerät muss nichts installiert werden, es öffnet nur `/player`. Für Überwachung gibt es zusätzlich `/api/health`.

### Typischer Einsatz: Bildschirmschoner für ein Wand-Tablet

Ein typischer Einsatz ist ein Android-Tablet an der Wand, auf dem **Fully Kiosk Browser** ein Smart-Home-Bedienfeld anzeigt. Fully hat eine Screensaver-Funktion: Wird das Tablet eine Weile nicht benutzt, ruft Fully eine frei wählbare URL auf, hier `http://<server>:3080/player`. Ohne Bedienung zeigt das Tablet dann die Fotos aus Synology Photos, bei Berührung oder Bewegung ist sofort wieder das Bedienfeld da. Die Einrichtung steht unter [Fully Kiosk](#fully-kiosk).

Ergebnisse der API-Prüfung: [`docs/phase1-synology-api.md`](docs/phase1-synology-api.md) · Änderungen je Version: [`CHANGELOG.md`](CHANGELOG.md)

---

## Installation

Es gibt zwei Wege. Beide führen zum selben Ergebnis, einem Dienst auf Port 3080.

| | **A: Installationsskript** (empfohlen) | **B: Manuell** |
|---|---|---|
| Für | Linux-Server mit systemd, z. B. Ubuntu, Debian, Raspberry Pi OS | Windows, macOS oder Linux ohne systemd, zum Ausprobieren oder für eigene Dienstverwaltung |
| Aufwand | Klonen, ein Befehl | Klonen, bauen, Umgebung setzen, Start selbst einrichten |
| Erledigt automatisch | Benutzer, Build, Admin-Passwort, systemd-Dienst mit Autostart und Härtung, Updates per Skript | – |

Danach folgt für beide Wege dieselbe [erste Einrichtung](#erste-einrichtung).

### Weg A: Installationsskript

**1. Voraussetzungen:** Node.js 22, npm, Git und systemd auf einem Rechner im selben Netz wie das NAS. Eine kleine VM oder ein Raspberry Pi reicht. Node.js 22 gibt es bei älteren Distributionen nicht über die normalen Paketquellen, dann z. B. über [NodeSource](https://github.com/nodesource/distributions) installieren. Prüfen mit `node -v`.

**2. Repository klonen** – genau nach `/opt/syno-photo-frame`, das Skript erwartet diesen Pfad:

```bash
sudo git clone https://github.com/serial/syno-photo-frame.git /opt/syno-photo-frame
```

<details>
<summary>Nur bei einem privaten Repository: Zugriff auf GitHub einrichten</summary>

Ist das Repository öffentlich, klappt `git clone` ohne Anmeldung, und dieser Schritt entfällt. Ist es privat, nimmt GitHub beim Klonen kein Kontopasswort an. Am einfachsten geht es dann mit der GitHub CLI. Die Anmeldung erfolgt einmalig als root, weil Installation und Updates mit `sudo` laufen:

```bash
sudo apt install gh              # bei älteren Ubuntu-Versionen: Paketquelle laut cli.github.com einrichten
sudo gh auth login               # GitHub.com → HTTPS → Yes → "Login with a web browser"
sudo gh auth setup-git           # git nutzt ab jetzt die gh-Anmeldung
```

`gh auth login` zeigt einen einmaligen Code wie `ABCD-1234` und versucht danach, einen Browser zu öffnen. Auf einem Server ohne Oberfläche scheitert das mit Meldungen wie `xdg-open: no method available`. Das ist harmlos, die Konsole wartet weiter:

1. Auf einem beliebigen Gerät mit Browser **https://github.com/login/device** öffnen, z. B. am PC oder Handy, und bei GitHub anmelden.
2. Den Code aus der Konsole eingeben und mit „Authorize“ bestätigen.
3. In der Konsole erscheint „Logged in as …“. Der Code gilt etwa 15 Minuten, danach `sudo gh auth login` einfach wiederholen.

Danach funktionieren `sudo git clone` und `sudo ./deploy/update.sh` ohne weitere Abfrage.

Die gh-Anmeldung gibt dem Server Zugriff auf alle Repositories des Kontos. Schlanker ist ein Deploy Key, der nur dieses Repository lesen darf. Dazu `sudo ssh-keygen -t ed25519 -f /root/.ssh/id_ed25519 -N ""` ausführen und den Inhalt von `/root/.ssh/id_ed25519.pub` auf GitHub unter Repository → Settings → Deploy keys eintragen, ohne Schreibzugriff. Danach `git@github.com:serial/syno-photo-frame.git` klonen.

</details>

**3. Installationsskript ausführen:**

```bash
cd /opt/syno-photo-frame
sudo ./deploy/install.sh
```

Das Skript

1. prüft die Node-Version und ob Port 3080 frei ist,
2. legt den unprivilegierten Benutzer `photoframe` an,
3. führt `npm ci`, `npm run build` und `npm prune --omit=dev` aus,
4. legt `/etc/syno-photo-frame.env` mit einem zufälligen Admin-Passwort an,
5. installiert, aktiviert und startet den systemd-Dienst `syno-photo-frame`, der auch nach einem Neustart des Servers automatisch läuft.

Am Ende meldet es `Fertig` mit der Adresse der Administration.

**4. Admin-Passwort anzeigen:**

```bash
sudo grep ADMIN_PASSWORD /etc/syno-photo-frame.env
```

Weiter mit der [ersten Einrichtung](#erste-einrichtung).

### Weg B: Manuell

Voraussetzungen: Node.js 22, npm und Git. Das Verzeichnis ist frei wählbar.

```bash
git clone https://github.com/serial/syno-photo-frame.git
cd syno-photo-frame
npm ci
npm run build
cp .env.example .env      # darin mindestens ADMIN_PASSWORD setzen
npm start                 # startet den Dienst auf Port 3080
```

- Der Dienst liest beim Start die `.env` im Projektverzeichnis. Alle Variablen stehen unter [Konfiguration](#konfiguration).
- Einstellungen, Freigabepasswörter und Cache landen in `./data` (änderbar mit `DATA_DIR`).
- `npm start` läuft nur, solange das Terminal offen ist. Für den Dauerbetrieb den Start selbst einrichten, z. B. mit der mitgelieferten systemd-Unit [`deploy/syno-photo-frame.service`](deploy/syno-photo-frame.service) als Vorlage oder der Aufgabenplanung unter Windows.
- Einen Vite-Server braucht es im Betrieb nicht. Express liefert das gebaute Frontend aus `dist/client` aus.

### Erste Einrichtung

Gilt für beide Wege:

1. `http://<server>:3080/admin` im Browser öffnen und mit dem Admin-Passwort anmelden.
2. Unter **Alben** die **NAS-Adresse im LAN** eintragen, z. B. `192.168.1.20`.
3. Den Freigabelink eines Albums einfügen und **Verbindung testen** klicken. Wie Alben und Links in Synology Photos angelegt werden, steht unter [Alben in Synology Photos vorbereiten](#alben-in-synology-photos-vorbereiten).
4. Nach Wunsch weitere Alben hinzufügen, Wiedergabe und Übergänge einstellen, dann **Änderungen speichern**.
5. `http://<server>:3080/player` auf dem Anzeigegerät öffnen, z. B. als Screensaver-URL in [Fully Kiosk](#fully-kiosk).

---

## Alben in Synology Photos vorbereiten

### Zwei Albumarten

Alben lassen sich in Synology Photos selbst anlegen, in der App auf dem Handy genauso wie im Browser. Für den Bilderrahmen eignen sich beide Arten, sie unterscheiden sich darin, wie Fotos ins Album kommen:

| | **Normales Album** | **Bedingtes Album mit Ordnerfilter** |
|---|---|---|
| Anlegen | Fotos in der Mediathek auswählen → „Zu Album hinzufügen“ | „Bedingtes Album erstellen“ → Bedingung **Ordner**, z. B. `PhotoLibrary/_Photo-Frame` |
| Fotos kommen hinein | Von Hand über die Oberfläche, Foto für Foto oder als Auswahl | Automatisch: Alles, was im gewählten Ordner liegt, gehört zum Album |
| Fotos ablegen | Fotos bleiben, wo sie sind. Das Album verweist nur auf sie, es entsteht keine Kopie | Fotos in den Ordner legen, z. B. per Upload in Synology Photos, File Station, Netzlaufwerk oder Handy-Backup |
| Foto entfernen | „Aus Album entfernen“. Das Foto bleibt in der Mediathek | Foto aus dem Ordner löschen oder verschieben |
| Geeignet für | Eine gezielte Auswahl aus der ganzen Mediathek | Einen Ordner, der ohne weitere Pflege einfach befüllt wird |

**Für den Bilderrahmen verhalten sich beide gleich.** Er liest über den Freigabelink immer den aktuellen Inhalt des Albums, ohne Zugriff auf Ordner oder Dateien und ohne DSM-Benutzer. Änderungen erscheinen bei der nächsten Synchronisierung: automatisch alle 15 Minuten (einstellbar) oder sofort mit „Jetzt synchronisieren“ in `/admin`. Beim bedingten Album muss Synology Photos neue Dateien vorher indizieren. Bei Fotos dauert das meist Sekunden bis wenige Minuten, Videos brauchen wegen der Konvertierung länger. Entfernte Fotos verschwinden bei der nächsten Synchronisierung auch aus dem Bilderrahmen.

Videos sollten von Synology Photos konvertiert sein (H.264), damit jeder Browser sie abspielen kann.

### Freigabelink anlegen

Album öffnen → **Teilen** → „Freigabelink aktivieren“ → Datenschutz „Öffentlich: Jeder mit dem Link kann ansehen“. Den Link kopieren und in `/admin` bei einem Album einfügen.

**Freigaben mit Passwort sind noch nicht getestet.** Synology kann einen Freigabelink zusätzlich mit einem Passwort schützen. In `/admin` gibt es dafür schon das Feld „Freigabepasswort“, und die Anmeldung ist eingebaut. Mit einer echten passwortgeschützten Freigabe wurde das aber noch nicht geprüft, es ist als künftige Erweiterung vorgesehen (siehe [Offene Punkte](#offene-punkte-und-mögliche-erweiterungen)). Für den Bilderrahmen den Link daher vorerst **ohne Passwort** freigeben.

**Das NAS wird nur über seine lokale IP angesprochen.** In `/admin` unter Alben die **NAS-Adresse im LAN** eintragen, z. B. `192.168.1.20`, optional mit Port. Synology erzeugt Freigabelinks oft mit dem externen Namen, z. B. `http://beispiel.synology.me:5500/mo/sharing/AbCdEf`. Diesen Link einfach einfügen: Beim Testen und Speichern ersetzt der PhotoFrame den Hostnamen automatisch durch die NAS-Adresse und speichert nur die IP-Variante. Hostnamen werden nie aufgelöst. So bleibt der Verkehr im LAN, auch wenn der Router den externen Namen intern nicht zurückleitet (kein NAT-Loopback) oder der Port nach außen gar nicht freigegeben ist.

**Mehrere Alben.** In `/admin` unter Alben lassen sich mit „Weiteres Album hinzufügen“ bis zu 20 Freigabelinks ergänzen. Jedes Album hat einen eigenen Test, ein eigenes Freigabepasswort und einen Schalter „Wird gezeigt / Pausiert“. Liegt ein Foto in mehreren Alben, zeigt der Bilderrahmen es nur einmal; es zählt das oberste Album.

---

## Betrieb

### Update

**Weg A (Installationsskript):**

```bash
cd /opt/syno-photo-frame
sudo ./deploy/update.sh
```

Das Skript sichert vorher `data/` (Einstellungen und Secrets, ohne Cache) nach `data/backup-<datum>.tar.gz` und behält die letzten fünf Sicherungen. Danach folgen `git pull`, `npm ci`, Build und Neustart. Die Einstellungen bleiben erhalten, weil sie nicht im Repository liegen.

**Weg B (manuell):** Im Projektverzeichnis `git pull`, `npm ci` und `npm run build` ausführen und den Dienst neu starten.

### Dienst verwalten (Weg A)

```bash
sudo systemctl status syno-photo-frame
sudo systemctl restart syno-photo-frame
journalctl -u syno-photo-frame -f
```

### Große Alben und Arbeitsspeicher

Es zählt die Summe aller aktiven Alben. Gemessen mit simuliertem NAS auf einem schnellen Windows-PC, also als Richtwert:

| Fotos | Arbeitsspeicher (Spitze) | Fotoliste an den Bilderrahmen (gzip) |
|---|---|---|
| 10.000 | ca. 105 MB | 0,2 MB |
| 50.000 | ca. 300 MB | 0,8 MB |
| 100.000 | ca. 525 MB | 1,6 MB |
| 200.000 | ca. 900 MB | 3,3 MB |

- **Speichergrenze bei Weg A:** Der systemd-Dienst darf höchstens 300 MB belegen (`MemoryMax=300M`). Ab etwa 50.000 Fotos wird das knapp, und Linux kann den Dienst dann beenden. Bei so großen Alben die Grenze mit `sudo systemctl edit syno-photo-frame` anheben, danach den Dienst neu starten. Die Einstellung bleibt bei Updates erhalten:

  ```ini
  [Service]
  MemoryMax=1G
  ```

- **Mehrere Bilderrahmen:** Im selben Test lieferte der Dienst rund 25 Bilder pro Sekunde, bei angenommenen 150 ms Antwortzeit des NAS. 20 gleichzeitige Videos mit je 17 Mbit/s liefen ohne Fehler.
- **Nicht gemessen:** das Tempo eines echten NAS mit so großen Alben, ein Raspberry Pi als Server, ältere Tablets sowie Videos in HEVC oder 4K.

### Admin-Passwort ändern

Das Passwort lässt sich bewusst nicht über `/admin` ändern. Es steht in der Zeile `ADMIN_PASSWORD=…`:

- **Weg A:** in **`/etc/syno-photo-frame.env`**. Die Datei gehört root, außer root darf nur der Dienst sie lesen.
- **Weg B:** in der `.env` im Projektverzeichnis.

```bash
sudo nano /etc/syno-photo-frame.env                   # Zeile ändern: ADMIN_PASSWORD=Wunsch-Kennwort
sudo systemctl restart syno-photo-frame               # übernehmen
```

- **Kein Rebuild, kein Update nötig.** Der Dienst liest die Datei nur beim Start, deshalb reicht ein Neustart. Das dauert ein bis zwei Sekunden, der Bilderrahmen macht danach selbst weiter.
- **Bestehende Anmeldungen werden ungültig.** Nach dem Neustart muss sich jeder Browser mit dem neuen Passwort neu anmelden.
- **Sonderzeichen:** Ohne weiteres gehen Buchstaben, Ziffern und `- _ . , : @`. Passwörter mit anderen Zeichen wie Leerzeichen, `$`, `#`, `\` oder Anführungszeichen gehören in einfache Anführungszeichen: `ADMIN_PASSWORD='ein geheimes Kennwort'`. Ein einfaches Anführungszeichen im Passwort selbst geht dann nicht.
- **Leere Zeile `ADMIN_PASSWORD=`:** Die Administration ist dann gesperrt, der Bilderrahmen läuft weiter.
- `update.sh` lässt die Datei unverändert. `install.sh` legt die Datei nur an, wenn es sie noch nicht gibt, und überschreibt ein geändertes Passwort nie.

---

## Fully Kiosk

- **Screensaver URL:** `http://<server>:3080/player`
- Die übrigen Screensaver-Einstellungen (Timeout, Bildschirm aus, Bewegungserkennung) bleiben unverändert.
- Ein spezieller User-Agent oder eingeschleustes JavaScript ist nicht nötig.
- Der Player merkt sich per `localStorage`, wo er war, und macht beim nächsten Start dort weiter. Das ist mit einem Neustart von Fully geprüft. Verwirft ein Gerät den Speicher doch einmal, beginnt der Player einfach neu. Ob fortgesetzt wurde, zeigt die Zeile „Start“ in den Debug-Infos (`/admin` unter Einblendungen).
- Videos starten stumm automatisch. Mit Ton klappt Autoplay nur, wenn Fully es erlaubt (Einstellung „Autoplay Videos“). Sonst spielt der Player das Video stumm ab.
- **Nachtruhe:** In `/admin` lässt sich eine Nachtruhe einschalten. Es gilt die [Uhrzeit des Servers](#uhrzeit-und-zeitzone). Der Player zeigt dann Schwarz oder eine gedimmte Uhr, die Hintergrundbeleuchtung bleibt aber an. Soll der Bildschirm nachts ganz aus sein, muss das über Fully oder das Tablet selbst laufen.

---

## Konfiguration

| Was | Wo |
|---|---|
| Server, Admin-Passwort, Netze | Umgebungsvariablen, siehe [`.env.example`](.env.example) |
| NAS-Adresse, Alben, Wiedergabe, Übergänge, Overlays, Nachtruhe | `/admin` → `data/settings.json` |
| Freigabepasswörter, Session-Secret | `data/secrets.json` (chmod 600, nie über die API sichtbar) |
| Fotoliste (Metadaten-Cache), optional Bild-Cache | `data/cache/` |

### Fotos zwischenspeichern

Unter „Aktualisierung und Speicher“ gibt es die Option **„Fotos zusätzlich auf diesem Server zwischenspeichern“**. Sie ist standardmäßig aus.

**Werden dadurch alle Bilder kopiert?** Nein, jedenfalls nicht im Voraus und nie die Originale. Gespeichert wird ein Foto erst, wenn ein Bilderrahmen oder die Vorschau es abruft. Läuft die Diashow lange genug und reicht der Platz, liegt irgendwann von jedem gezeigten Foto eine verkleinerte Fassung auf dem Server.

| | Ohne Option (Standard) | Mit Option |
|---|---|---|
| Fotos | Kommen vom NAS und werden nur durchgereicht | Beim ersten Abruf vom NAS, danach vom Server |
| Auf dem Server gespeichert | Keine Fotos | Verkleinerte JPEG-Fassungen von Synology in `data/cache/media/`, nicht die Originale |
| Videos | Immer direkt vom NAS | Immer direkt vom NAS |
| NAS kurz nicht erreichbar | Es laufen nur Fotos, die der Browser noch gespeichert hat | Bereits gespeicherte Fotos laufen weiter, wenn auch die Fotoliste lokal gemerkt wird (Standard) |

- **Größe:** Standardmäßig höchstens 512 MB, einstellbar von 16 MB bis 20 GB. Ist die Grenze erreicht, löscht der Dienst die am längsten nicht abgerufenen Fotos.
- **Sinnvoll,** wenn das NAS in den Ruhezustand gehen oder entlastet werden soll oder mehrere Bilderrahmen dieselben Fotos zeigen.
- **Entfernte Fotos:** Was aus dem Album verschwindet, zeigt der Bilderrahmen nach der nächsten Aktualisierung nicht mehr. Die gespeicherte Datei bleibt aber liegen, bis sie verdrängt oder der Cache geleert wird.
- **Ausschalten** löscht nichts. Dafür gibt es in `/admin` den Knopf „Bild-Cache leeren“.

Wichtige Umgebungsvariablen:

| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` / `HOST` | `3080` / `0.0.0.0` | HTTP-Server |
| `ADMIN_PASSWORD` | – | Pflicht für `/admin`. Ohne Passwort bleibt die Administration gesperrt. |
| `DATA_DIR` | `./data` | Einstellungen, Secrets, Cache |
| `ALLOWED_CLIENT_NETWORKS` | private Netze | Wer Player, Medien und API aufrufen darf (CIDR-Liste) |
| `TRUST_PROXY` | – | Hinter einem Reverse-Proxy z. B. `loopback` |
| `TZ` | Zeitzone des Systems | Zeitzone für Nachtruhe und Uhr, z. B. `Europe/Berlin` |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |

### Uhrzeit und Zeitzone

Nachtruhe, Uhr und Datum auf dem Bilderrahmen richten sich nach dem Server, damit eine falsch gehende Uhr am Tablet nicht stört. Welche Uhrzeit gilt, steht in `/admin` unter Nachtruhe. Viele Server laufen ab Werk auf UTC. Dann gilt die Zeitzone des Anzeigegeräts. So stellst du die Zeitzone des Servers ein:

```bash
sudo timedatectl set-timezone Europe/Berlin
sudo systemctl restart syno-photo-frame
```

### Layouts der Einblendungen

In `/admin` unter Einblendungen wählst du, welche Angaben erscheinen, wie sie angeordnet sind und wie groß sie sind. Die Vorschau zeigt jede Änderung sofort.

| Dezent (Standard) | Große Uhr |
|---|---|
| ![Layout Dezent: kleine Uhr oben rechts, Fotoinfos unten links](docs/screenshots/layout-dezent.png) | ![Layout Große Uhr: kräftige Uhr unten links, Fotoinfos unten rechts](docs/screenshots/layout-grosse-uhr.png) |
| **Mittig** | **Infoleiste** |
| ![Layout Mittig: schlanke Uhr unten in der Mitte](docs/screenshots/layout-mittig.png) | ![Layout Infoleiste: Uhr und Fotoinfos in einer Leiste am unteren Rand](docs/screenshots/layout-infoleiste.png) |

---

## Architektur

```mermaid
flowchart LR
    subgraph TAB["Anzeigegerät, z. B. Tablet"]
        fully["Fully Kiosk Browser"]
        player["/player<br/>Vollbild-Diashow"]
    end

    admin["Browser am PC<br/>/admin"]

    subgraph SRV["Server :3080"]
        api["Node.js-Dienst<br/>API · Medien-Proxy · Sync"]
        store[("data/<br/>Einstellungen · Cache")]
    end

    subgraph NAS["Synology NAS"]
        photos[("Synology Photos<br/>freigegebene Alben")]
    end

    fully -->|Screensaver| player
    player -->|Playlist, Medien| api
    admin -->|Einstellungen| api
    api --- store
    api -->|Freigabe-API| photos
```

Alles läuft im lokalen Netz. Ablauf: Der Dienst liest über die Freigabelinks regelmäßig die Fotoliste aus Synology Photos, alle 15 Minuten und bei Fehlern mit Backoff. Bilder und Videos holt er erst, wenn der Bilderrahmen sie anfordert, und reicht sie durch. Das Anzeigegerät spricht nur mit dem Dienst, nie direkt mit dem NAS, und das NAS wird nur über seine lokale IP angesprochen. Ins Internet geht keine Verbindung. Das Admin-Passwort liest der Dienst beim Start aus `/etc/syno-photo-frame.env`.

Im Code:

```text
Synology Photos ──(Freigabe-API)──▶ Node.js-Prozess (Express)
                                     ├─ server/services/synology-client.ts  Session, Album, Liste, Vorschau, Stream
                                     ├─ server/services/playlist-service.ts Sync, Backoff, letzte gültige Liste
                                     ├─ server/routes/media.ts              Proxy (Range, ETag, kein offener Proxy)
                                     ├─ server/services/settings-service.ts Validierung, atomares Speichern
                                     ├─ server/services/cache-service.ts    Metadaten- und Bild-Cache (LRU)
                                     └─ dist/client                         Vue: /player und /admin
```

- **Fotos** laufen über die Synology-Vorschaubilder (`xl`, 1280 px, JPEG). Damit funktionieren auch HEIC-Fotos vom iPhone, und der Server muss keine Bilder verarbeiten.
- **Videos** kommen über `SYNO.Foto.Streaming`. Range-Requests werden durchgereicht und nichts wird im Speicher gepuffert. Es gibt keine Transkodierung. Was der Browser nicht abspielen kann, wird übersprungen oder auf Wunsch als Standbild gezeigt.
- **Player:** Zwei übereinanderliegende Ebenen. Das nächste Medium ist dekodiert, bevor der Übergang mit der Web Animations API startet. Fehlerhafte Medien werden übersprungen, hängende Videos nach 20 s ohne Fortschritt abgebrochen.
- **Ausfälle:** Ist das NAS nicht erreichbar, läuft der Bilderrahmen mit der letzten Liste weiter. Die Synchronisierung versucht es mit Backoff erneut (1, 2, 4 … Minuten), abgelaufene Sessions werden automatisch erneuert.

### Sicherheit

- Admin-Login mit HMAC-signiertem Cookie (HttpOnly, SameSite=Strict, 12 h). Nach 5 Fehlversuchen wird der Login eine Minute gesperrt.
- Öffentliche Antworten (`/api/settings`, `/api/playlist`, `/api/sources`) enthalten keine Freigabelinks, Tokens oder Passwörter. Logs maskieren Passphrasen.
- Der Medien-Proxy kennt nur IDs aus der synchronisierten Liste und öffnet keine beliebigen URLs.
- SSRF-Schutz: Synology wird nur per privater IP angesprochen, Hostnamen werden durch die NAS-Adresse ersetzt und nie aufgelöst. Redirects werden nicht verfolgt.
- Zugriff standardmäßig nur aus privaten Netzen. Security-Header (CSP, nosniff), systemd-Härtung.
- HTTPS ist optional über einen Reverse-Proxy wie Apache oder nginx möglich (`TRUST_PROXY=loopback`). Dann ist das Admin-Cookie automatisch `Secure`.

Sicherheitslücken bitte vertraulich melden, nicht als öffentliches Issue. Wie das geht, steht in [`SECURITY.md`](SECURITY.md).

---

## Entwicklung

```bash
cp .env.example .env      # ADMIN_PASSWORD und SYNOLOGY_SHARE_URL setzen
npm install
npm run dev               # Backend :3080 + Vite :5173 (mit API-Proxy)
```

| Befehl | Zweck |
|---|---|
| `npm run test:synology -- <link>` | Machbarkeitsprüfung gegen ein echtes Album (Phase 1) |
| `npm run demo` | Demo ohne NAS und ohne echte Fotos unter `http://localhost:3090` (Passwort `demo`), z. B. für Screenshots. Hochkant, Querformat, Quadrat und Panorama wechseln sich ab, damit der unscharfe Rand gut zu sehen ist |
| `npm test` | Unit-, Integrations- und Oberflächentests (mit nachgebauter Synology-Freigabe). Laufen auf GitHub bei jedem Push auf `main` und bei Pull Requests |
| `npm run typecheck` | TypeScript für Server und Client |
| `npm run build` | `dist/server` und `dist/client` |

Dependabot schlägt einmal im Monat gebündelte Paket-Updates als Pull Request vor, Sicherheitsupdates sofort. Große Versionssprünge bei npm-Paketen macht der Maintainer von Hand.

## Herkunft der Synology-Schnittstelle

Der PhotoFrame nutzt dieselbe Web-Schnittstelle, die auch die Freigabeseite von Synology Photos im Browser verwendet: `webapi/entry.cgi` mit den Bereichen `SYNO.Foto.Browse.*`, `SYNO.Foto.Thumbnail` und `SYNO.Foto.Streaming`.

- **Herkunft:** Die Schnittstelle gehört zu Synology Photos und damit zu Synology. Sie ist **nicht Open Source** und wird von Synology nicht öffentlich dokumentiert. Eine offizielle Referenz gibt es nur für einzelne DSM-Bereiche wie die Anmeldung, nicht für Synology Photos.
- **Der Client ist eine Eigenentwicklung.** `server/services/synology-client.ts` kommt ohne fremde Bibliothek aus. Aufrufe und Parameter wurden ermittelt, indem die Anfragen der Synology-Freigabeseite im Browser beobachtet und gegen ein echtes NAS nachgestellt wurden. Die Ergebnisse stehen in [`docs/phase1-synology-api.md`](docs/phase1-synology-api.md). Zur allgemeinen Orientierung gibt es öffentlich zugängliche, inoffizielle Beschreibungen der Schnittstelle aus der Community. Code wurde daraus nicht übernommen.
- **Rechtlich:** Der PhotoFrame macht nichts anderes als ein Browser mit einem Freigabelink. Er greift auf Alben zu, die der Besitzer selbst „für alle mit dem Link“ freigegeben hat. Anmeldedaten oder Sperren umgeht er nicht.
- **Risiko:** Weil die Schnittstelle inoffiziell ist, kann Synology sie mit einem Update von Synology Photos ändern. Geprüft ist sie mit Synology Photos unter DSM 7. Bricht etwas, zeigt `/admin` den Fehler beim Album an, und `npm run test:synology -- <link>` prüft den Ablauf Schritt für Schritt.

## Offene Punkte und mögliche Erweiterungen

**Geprüft:** Dauerbetrieb über 9 Tage im Einsatz mit Fully Kiosk auf einem Tablet, ohne Fehler oder Warnungen im Log. Der Dienst braucht dabei rund 50 MB Arbeitsspeicher. Abgelaufene Synology-Sessions erneuert er selbstständig. Videos laufen in Fully automatisch und mit Ton. Nach einem Neustart von Fully macht die Diashow dort weiter, wo sie aufgehört hat.

**Mögliche Erweiterungen**

- **Passwortgeschützte Album-Freigaben (vorbereitet, noch nicht getestet):** In Synology lässt sich ein Freigabelink zusätzlich mit Passwort schützen. Feld und Anmeldung (`SYNO.Core.Sharing.Login`) sind im PhotoFrame schon eingebaut, das Passwort wird getrennt in `data/secrets.json` gespeichert. Mit einer echten passwortgeschützten Freigabe ist das aber noch nicht geprüft. Bis dahin gilt die Funktion als nicht unterstützt. Rückmeldungen, ob es klappt, sind willkommen.
- **BeeStation mit BeePhotos (ungeprüft):** Die BeeStation von Synology verwaltet Fotos mit BeePhotos statt Synology Photos, kennt aber ebenfalls Freigabelinks für Alben. Läuft dahinter dieselbe Freigabe-Schnittstelle wie bei Synology Photos, könnte der Bilderrahmen solche Alben ohne große Änderungen anzeigen. Das muss mit einem echten Gerät geprüft werden. Rückmeldungen von BeeStation-Besitzern sind willkommen.
- **Mehr Darstellungsformate:** Für die Uhrzeit das 12-Stunden-Format und eine Analoguhr. Für Hochkantfotos zwei nebeneinander statt eines mit unscharfem Rand. Für die Fotos ein Passepartout, also ein heller Rand um das Bild wie bei einem gerahmten Abzug. Ausblenden lässt sich die Uhrzeit schon heute, unter Einblendungen mit dem Haken „Uhrzeit“.
- **Einstellungen sichern und wiederherstellen:** In `/admin` die Konfiguration als Datei herunterladen und wieder einspielen, z. B. vor einem Umzug auf einen anderen Server. Freigabepasswörter wären in der Sicherung nur auf Wunsch enthalten. Heute legt `deploy/update.sh` vor jedem Update automatisch eine Sicherung von `data/` an (`data/backup-*.tar.gz`, die letzten fünf). Einspielen geht dann nur von Hand mit `tar -xzf`.

## Lizenz

[MIT](LICENSE): Nutzung, Änderung und Weitergabe sind frei, auch kommerziell, solange der Lizenz- und Copyright-Hinweis erhalten bleibt. Es gibt keine Gewährleistung.

Der Code ist eine Eigenentwicklung. Funktionsumfang und Ideen sind von bestehenden Open-Source-Projekten rund um Synology Photos inspiriert. Code wurde daraus nicht übernommen, die Synology-Anbindung wurde direkt an einem echten NAS ermittelt.

### Marken

Syno Photo Frame ist ein unabhängiges Open-Source-Projekt und kein offizielles Produkt von Synology. Es steht in keiner Verbindung zu Synology Inc. und wird von Synology weder unterstützt noch geprüft. Synology, DSM und Synology Photos sind Marken der Synology Inc. Die Namen werden hier nur verwendet, um zu beschreiben, womit das Projekt zusammenarbeitet.

### Entstehung mit KI-Unterstützung

Dieses Projekt wurde mit Unterstützung von Claude (Anthropic) als KI-Programmierassistent entwickelt. Spezifikation, Entscheidungen, Tests am echten System und Freigabe lagen beim Maintainer. Die Lizenz gilt für den gesamten Code unabhängig davon, wie er entstanden ist. Beiträge und Fehlermeldungen sind willkommen, gern auch KI-gestützt, solange sie geprüft und getestet sind.
