# Änderungen

Versionen nach [Semantic Versioning](https://semver.org/lang/de/): Die mittlere Stelle steigt bei neuen Funktionen, die letzte bei Fehlerkorrekturen. Die installierte Version steht in `/admin` unter System.

## 1.4.1 – 24.12.2026

- **Sehr große Alben:** Ab etwa 125.000 Fotos brach das Einlesen mit „Maximum call stack size exceeded“ ab. Behoben.
- **Fotoliste komprimiert:** Der Server schickt die Fotoliste mit gzip an den Bilderrahmen. Das hilft Tablets mit schwachem WLAN bei großen Alben.

## 1.4.0 – 23.12.2026

- **Layouts für die Einblendungen:** Neben der bisherigen Anordnung („Dezent“) gibt es „Große Uhr“, „Mittig“ und „Infoleiste“, mit Symbolen für Aufnahmedatum, Ort, Album und Dateiname. Auswahl in `/admin` unter Einblendungen, bestehende Installationen behalten „Dezent“.
- **Größe der Einblendungen:** Klein, Mittel oder Groß, für alle Layouts.
- **Countdown:** Ring und Sekunden stehen bei den neuen Layouts oben rechts, damit sie nichts verdecken.

## 1.3.1 – 23.12.2026

- **Uhrzeit vom Server:** Nachtruhe, Uhr und Datum auf dem Bilderrahmen richten sich nach Uhr und Zeitzone des Servers statt nach dem Anzeigegerät. Die Administration zeigt die geltende Uhrzeit bei der Nachtruhe an. Steht der Server auf UTC, gilt weiter die Zeitzone des Anzeigegeräts.
- **Einstellungen kommen schneller an:** Der Bilderrahmen fragt alle 15 Sekunden statt einmal pro Minute nach. Eine hängende Verbindung hält ihn nicht mehr auf.
- **Neue Version ohne Handgriff:** Nach einem Update auf dem Server lädt sich der Bilderrahmen selbst neu. Beim Wechsel auf 1.3.1 ist das ein letztes Mal von Hand nötig.

## 1.3.0 – 23.12.2026

- **Nachtruhe (optional):** Der Bilderrahmen pausiert zu einstellbaren Zeiten und zeigt einen schwarzen Bildschirm, auf Wunsch mit gedimmter Uhr. Standardmäßig aus, einschalten in `/admin` unter Nachtruhe.
- **Automatische Tests:** GitHub Actions prüft Typen, Tests und Build bei jedem Push auf `main` und bei Pull Requests. Neu sind Tests für Bilderrahmen und Administration.
- **Pakete aktualisiert:** Kleine Updates, unter anderem für Vue und Vite.

## 1.2.1 – 21.12.2026

- **Update-Skript:** `deploy/update.sh` brach mit „tar: .: Datei hat sich beim Lesen geändert“ ab, weil die Sicherung im Ordner entstand, den sie gerade einpackt. Das Archiv entsteht jetzt außerhalb von `data/` und wird danach dorthin verschoben.

## 1.2.0 – 21.12.2026

- **Bild-Cache erklärt:** Administration und README beschreiben, was „Fotos zusätzlich auf diesem Server zwischenspeichern“ speichert und was nicht.
- **Bild-Cache nur für JPEG:** Andere Bildformate werden durchgereicht statt gespeichert, weil der Cache alles als JPEG ausliefert.
- **Video in der README:** Ein kurzer Rundgang durch Bilderrahmen und Administration.
- **Demo-Modus:** Neue Motive in wechselnden Formaten zeigen, wie Hochkant- und Querformatfotos dargestellt werden. Die Screenshots in der README sind damit neu aufgenommen.

## 1.1.0 – 21.12.2026

- **Countdown bis zum nächsten Foto:** Unter Einblendungen als Linie am unteren Rand, kleiner Ring oder Sekundenanzeige. Bei Videos ausgeblendet.
- **Debug-Infos auf dem Bilderrahmen:** Zeigen oben links, ob die Diashow nach einem Neustart fortgesetzt wurde, die aktuelle Position, wann sie zuletzt gespeichert wurde, und Angaben zum Gerät.

## 1.0.0 – 20.12.2026

Erste öffentliche Version: Synology-Photos-Alben über Freigabelinks als Diashow im Browser, mehrere Alben, Übergänge und Ken-Burns-Effekt, Videos, Einblendungen, Administration mit Live-Vorschau, Installations- und Update-Skript für Ubuntu mit systemd.
