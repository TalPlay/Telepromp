# Telepromp

Ein Teleprompter, der deinem gesprochenen Wort folgt. Das Skript scrollt
automatisch mit, springt auch dann an die richtige Stelle, wenn du frei
formulierst, und erinnert dich an wichtige Aussagen, die du ausgelassen hast.

**Alles bleibt auf deinem Gerät.** Die Spracherkennung läuft als WebAssembly
im Browser (Vosk). Es wird kein Audio und kein Skripttext übertragen – weder an
einen Server noch an Dritte. Nach dem ersten Laden funktioniert die App
vollständig offline, auch im Flugmodus.

## Einrichten

### Auf dem Präsentationsrechner (zweiter Bildschirm)

1. Die Seite im Browser öffnen (Chrome, Edge, Firefox oder Safari).
2. Skript einfügen, **Vortrag starten**, **Zuhören starten** – beim ersten Mal
   wird das Sprachmodell geladen (Deutsch 46 MB, Englisch 41 MB).
3. Browserfenster auf den zweiten Bildschirm ziehen, mit `F11` in den Vollbildmodus.

### Auf dem Tablet

1. Dieselbe Adresse auf dem Tablet öffnen.
2. Über das Teilen-Menü **Zum Home-Bildschirm** hinzufügen – die App läuft danach
   wie eine installierte App, ohne Browserleiste.
3. Einmal **Zuhören starten** drücken, damit das Sprachmodell geladen und im
   Gerät gespeichert wird. Ab dann geht es ohne Netz.

Solange der Prompter zuhört, hält er den Bildschirm wach – ohne das würde ein
Tablet mitten im Vortrag abdunkeln, weil du es ja nicht anfasst. Verweigert das
Gerät diese Sperre, weist die App darauf hin; dann die automatische Sperre in
den Geräteeinstellungen auf „Nie" stellen.

Rechner und Tablet arbeiten unabhängig voneinander: Jedes Gerät hört über sein
eigenes Mikrofon zu, es gibt keine Verbindung zwischen beiden.

> Das Mikrofon gibt der Browser nur über **HTTPS oder localhost** frei. Eine per
> Doppelklick geöffnete HTML-Datei (`file://`) bekommt keinen Mikrofonzugriff.

### Skripte zwischen Geräten austauschen

**Exportieren** schreibt alle Skripte in eine JSON-Datei, **Importieren** liest
sie wieder ein – per USB-Stick, AirDrop oder Mail. Ohne Cloud.

## Sprache: der häufigste Stolperstein

Das Sprachmodell muss zum Text passen. Ein deutsches Modell presst englische
Rede in deutsche Wörter – dabei kommt Kauderwelsch heraus, der zu keiner Stelle
im Skript passt, und der Prompter bleibt stehen. Die App erkennt die Sprache
deines Textes deshalb selbst und weist dich im Editor darauf hin, wenn die
Einstellung nicht dazu passt. In der Leiste oben zeigt ein Knopf die aktive
Sprache (**DE** / **EN**); ein Tippen darauf schaltet um und lädt das passende
Modell – auch mitten im Vortrag.

## Skript schreiben

Text einfach einfügen; Absätze bleiben Absätze. Vier Zeichen steuern den Rest:

| Schreibweise | Wirkung |
| --- | --- |
| `# Kapitel` | Sprungmarke, erscheint in der Kapitelliste (`##` für Unterpunkte) |
| `==Kernaussage==` | Wichtige Stelle – wird hervorgehoben und erinnert dich, wenn du sie auslässt |
| `**betont**` | Nur optische Hervorhebung |
| `> Regieanweisung` | Notiz für dich (z. B. „Folie 3 zeigen“) – wird angezeigt, aber nicht mitgesprochen |

### Skript einsprechen statt tippen

Der Knopf **🎙 Diktieren** im Editor nimmt das Skript per Sprache auf – mit
derselben lokalen Erkennung, es wird also auch hier nichts übertragen. Der
Nebeneffekt ist der eigentliche Gewinn: Beim Formulieren hörst du schon, wie
der Text später klingt.

Die Erkennung liefert Text ohne Satzzeichen, deshalb sprichst du sie mit:

| Gesagt | Ergebnis |
| --- | --- |
| „Punkt", „Komma", „Fragezeichen", „Ausrufezeichen", „Doppelpunkt" | `. , ? ! :` |
| „neue Zeile" / „neuer Absatz" | Zeilenumbruch / Leerzeile |
| „groß" | schreibt das nächste Wort groß (für Namen und Substantive) |
| „wichtig" … „wichtig" | `==Markierung==` – der Teil dazwischen wird zur Kernaussage |
| „betont" … „betont" | `**Betonung**` |
| „Kapitel" / „Abschnitt" | beginnt eine Überschrift (`#` bzw. `##`) |
| „Notiz" | beginnt eine Regieanweisung (`>`) |

Bei Überschriften und Notizen beendet ein gesprochenes „Punkt" die Zeile, statt
einen Punkt zu setzen. Damit lässt sich ein Skript komplett freihändig anlegen:
„Kapitel Ergebnisse Punkt – unser Umsatz ist wichtig um 25 Prozent gestiegen
wichtig Punkt – Notiz Umsatzfolie zeigen Punkt". Eine Markierung, die du zu
schließen vergisst, schließt die App beim Beenden selbst.

Nach jedem Satzende wird automatisch großgeschrieben. Zwei Dinge, die du wissen
solltest: Deutsche Substantive bleiben klein – der diktierte Text ist ein
Rohentwurf, den du anschließend überfliegst. Und wenn du das Wort „Punkt"
wirklich sagen willst („der wichtigste Punkt"), wird daraus ein Satzzeichen;
solche Stellen tippst du besser.

Beim Beenden wird der angefangene Satz noch übernommen. Sprichst du sehr lange
ohne Pause, schließt die App zwischendurch selbst ab, damit der Text nicht erst
am Ende erscheint.

Zahlen, Prozente und gängige Abkürzungen musst du nicht ausschreiben: `25 %`,
`1.200 Euro`, `z.B.` und `Mio.` werden beim Abgleich automatisch so behandelt,
wie man sie ausspricht.

## Während des Vortrags

| Bedienelement | Funktion |
| --- | --- |
| **Zuhören starten** | Mikrofon an/aus (Leertaste) |
| **DE / EN** | Sprache des Skripts – schaltet das Erkennungsmodell um |
| **Folgen / Hier weiterlesen** | Sobald du selbst scrollst, pausiert das Mitscrollen und der Knopf wird zu **Hier weiterlesen**: ein Druck übernimmt die Stelle, die gerade an der Lesezeile steht (Taste `F`) |
| **Position suchen** | Sucht deine Stelle im gesamten Skript (Taste `R`) – falls du bewusst woanders eingestiegen bist |
| **Kapitel** | Direkt zu einem Abschnitt springen |
| Tippen auf ein Wort | Setzt die Leseposition genau dorthin |
| `↑` / `↓` | Position von Hand ein Stück verschieben |
| **☰** | Schriftgröße, Zeilenabstand, Lesezeile, helles Design, Spiegelung, Mikrofonauswahl |

Der Zähler oben rechts zeigt die verstrichene Zeit und – aus deinem tatsächlichen
Sprechtempo hochgerechnet – die geschätzte Restzeit.

### Was die Statusanzeige sagt

| Anzeige | Bedeutung |
| --- | --- |
| **hört zu** | Deine Stelle im Skript ist gefunden, alles läuft |
| **freies Sprechen** | Ton kommt an, passt aber gerade zu keiner Stelle. Nach fünf Sekunden durchsucht die App das gesamte Skript nach dir |
| **kein Ton** | Das Mikrofon liefert nichts – unter **☰** ein anderes auswählen |

Daneben laufen die zuletzt erkannten Wörter mit. Daran siehst du sofort, ob das
Mikrofon dich hört und wie gut es dich versteht.

### Wie das Mitlaufen sich verhält

* **Freies Formulieren** ist eingeplant: Der Abgleich vergleicht Wortfolgen
  unscharf, einzelne andere oder fehlende Wörter ändern nichts.
* **Längere Exkurse** (Zwischenfrage, Anekdote) frieren die Position ein, statt
  wegzudriften. Die Anzeige wechselt auf „freies Sprechen“. Sobald du wieder
  Skriptwörter sagst, springt der Prompter an die passende Stelle.
* **Rücksprünge** – etwa wenn du einen Punkt wiederholst – passieren erst, wenn
  die Stelle mehrfach hintereinander bestätigt wurde. So bleibt das Bild ruhig.

### Wichtige Stellen

Eine `==markierte==` Aussage gilt als gesagt, sobald genug ihrer Kernwörter
gefallen sind – egal in welcher Formulierung. Hast du sie beim Verlassen des
Absatzes nicht gesagt, erscheint sie in der Leiste am Rand und die Stelle im
Text bleibt rot markiert. Der Fließtext wird dabei nie verdeckt. Die Erinnerung
bleibt stehen, bis du den Punkt nachholst (dann verschwindet sie von selbst)
oder auf **Erledigt** tippst.

## Sprachmodelle

Deutsch und Englisch liegen im Repository unter `models/` und werden von
derselben Adresse geladen wie die App – es geht kein Abruf an Dritte. In der
Bibliothek zeigt die Übersicht, welche Modelle bereits offline verfügbar sind;
dort lassen sie sich auch vorab laden. Die Sprache stellst du je Skript ein.

Die Archive liegen in der Cache API unter einem versionierten Namen
(`telepromp-models-v1`); der Service Worker entfernt beim Aktivieren alles, was
nicht mehr dazugehört. Beim ersten Laden bittet die App um dauerhaften Speicher
(`navigator.storage.persist()`) – ohne diese Zusage räumt der Browser bei
Platzmangel auf, und Safari löscht Website-Daten schon nach etwa einer Woche
ohne Besuch. Genau dann fehlte vor dem Vortrag das Modell. Die Übersicht zeigt,
ob der Speicher dauerhaft ist, und bietet an, die Zusage nachzuholen. Ist der
Cache nicht verfügbar – privates Fenster, Speicher voll –, lädt die App das
Modell normal über das Netz, statt abzubrechen.

## Entwicklung

```bash
npm test        # Abgleich- und Erinnerungslogik (Node, ohne Browser)
npm run serve   # http://localhost:8080
```

Kein Build-Schritt, keine Abhängigkeiten zur Laufzeit: statische Dateien und
ES-Module. Aufbau:

| Datei | Aufgabe |
| --- | --- |
| `js/parser.js` | Skriptformat → Tokens, Blöcke, Markierungen, Kapitel |
| `js/normalize.js` | Wortnormalisierung, Zahlen und Abkürzungen wie gesprochen |
| `js/matcher.js` | Lokales Alignment (Smith-Waterman) zwischen Sprache und Skript |
| `js/reminders.js` | Zustand der wichtigen Stellen: gesagt, ausgelassen, nachgeholt |
| `js/language.js` | Erkennt, ob ein Skript deutsch oder englisch ist |
| `js/dictation.js` | Diktat: Sprachbefehle, Satzzeichen, Großschreibung |
| `js/asr.js` | Mikrofon → Vosk-Worker |
| `js/prompter.js` | Darstellung, Hervorhebung, weiches Scrollen |
| `js/storage.js` | Skripte (IndexedDB) und Einstellungen (localStorage) |
| `sw.js` | Offline-Cache für App und Sprachmodelle |

Zur Diagnose steht in der Browserkonsole `telepromp` bereit; mit
`telepromp.debug.feed(['guten','morgen'], 0)` lässt sich erkannte Sprache
simulieren, ohne ins Mikrofon zu sprechen.

## Wenn die Erkennung schlecht ist

Für das Mitlaufen muss die Erkennung nicht gut sein – sie muss nur ungefähr
stimmen. Der Abgleich ist darauf ausgelegt, auch dann noch zu folgen, wenn nur
etwa ein Drittel der Wörter richtig ankommt. Gemessen an einem 90-Wörter-Abschnitt:

| korrekt erkannte Wörter | erreichte Position (Ziel: 90) |
| --- | --- |
| 20 % | 31 |
| 30 % | 67 |
| 40 % | 88 |
| 60 % | 90 |

Den größten Sprung bringt aber etwas anderes: Beim Vortrag ist das Skript
bekannt, also muss der Erkenner nicht aus dem gesamten Wortschatz raten.
Standardmäßig wählt er nur noch aus den Wörtern deines Skripts (abschaltbar
unter **☰**, „Nur Skriptwörter erkennen"). Damit werden auch Fachbegriffe
getroffen, die das Modell sonst nicht kennt – gemessen an einem Satz mit
„Konnektivität, Effizienz und Erfahrung":

| | erkannt als | Trefferquote |
| --- | --- | --- |
| freier Wortschatz | „kollektivität … safe ahnung beträfen" | 19 von 26 |
| nur Skriptwörter | „konnektivität … betreffen" | 25 von 25 |

Für alles, was nicht im Skript steht, bleibt Raum: Der Erkenner darf es als
unbekannt markieren, statt es zu einem Skriptwort zu verbiegen. Beim **Diktat**
greift das naturgemäß nicht – dort entsteht der Text ja erst, und Fachbegriffe
bleiben dort die Schwachstelle des kompakten Modells.

Zwei Dinge kosten dagegen wirklich Qualität, und die siehst du in der Leiste
oben und unter **☰**:

* **Falsches Sprachmodell.** Deutsche Rede mit englischem Modell ergibt
  Kauderwelsch. Die Diagnosezeile nennt das geladene Modell und warnt, wenn es
  nicht zur Skriptsprache passt.
* **Bluetooth-Kopfhörer als Mikrofon.** Sobald ein Headset auch als Eingang
  dient, schaltet der Bluetooth-Stack auf Telefonqualität (8 kHz) – damit
  erkennt kein Modell mehr zuverlässig. Das eingebaute Mikrofon des Tablets ist
  dann die bessere Wahl. Die App weist darauf hin, wenn sie Schmalband sieht.

Die Aufnahme läuft mit 16 kHz, der Rate, auf die die Modelle trainiert sind.

## Grenzen

* Die Erkennung nutzt die kompakten Vosk-Modelle. Sie sind auf Diktiersprache
  ausgelegt: bei starkem Dialekt, viel Fachvokabular oder lauter Umgebung sinkt
  die Trefferquote. Für das Mitlaufen reicht das, weil gegen den bekannten
  Skripttext abgeglichen wird – aber ein Headset oder Ansteckmikrofon hilft
  spürbar gegenüber dem eingebauten Laptopmikrofon.
* Sehr kurze, im Skript mehrfach identische Passagen können den Abgleich
  kurzzeitig verwirren; **Position suchen** stellt das sofort wieder her.
* Ein iPad braucht iOS 14.5 oder neuer.
