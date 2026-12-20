# Sicherheit

## Sicherheitslücken melden

Sicherheitslücken bitte **nicht als öffentliches Issue** melden, sondern vertraulich über **„Report a vulnerability“** im Reiter *Security* dieses Repositories. Die Meldung sieht dann nur der Maintainer.

Hilfreich sind eine kurze Beschreibung, die betroffene Version oder der Commit und die Schritte zum Nachstellen.

Das Projekt wird in der Freizeit gepflegt. Feste Reaktionszeiten gibt es deshalb nicht, gemeldete Lücken werden aber vorrangig behandelt.

## Unterstützte Versionen

Unterstützt wird nur der aktuelle Stand von `main`. Sicherheitskorrekturen gibt es nur dort, ältere Stände werden nicht nachgepflegt.

## Einsatzbereich

Syno Photo Frame ist für den Betrieb **im lokalen Netz** gedacht. Der Dienst sollte nicht direkt aus dem Internet erreichbar sein, also keine Portfreigabe am Router. Für den Zugriff von außen besser ein VPN nutzen.

Welche Schutzmaßnahmen eingebaut sind, steht in der [README unter Architektur → Sicherheit](README.md#sicherheit).
