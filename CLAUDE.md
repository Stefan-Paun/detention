# Nachsitzen

Werwolf-artiges Spiel: Stefan + sechs Claude-Figuren (Mira, Jonas, Lea, Tarik, Nora, Sam; Ben ersetzt den Menschen beim Zuschauen) nachts in einer Schule, eine ist der Schatten. Node >= 20, keine Abhängigkeiten, Deutsch im Code. Privates Projekt, Plan in `docs/PLAN.md`.

## Befehle

- `npm test`: alles ohne Netz (Regeln, Gehirn mit Fake-API, Kosten, Simulation). Exit-Code prüfen. Auf GitHub läuft dasselbe bei Push auf main und bei Pull Requests mit Node 20 und 22 (`.github/workflows/test.yml`).
- `npm run simuliere`: Partien mit Skript-Gehirnen, kostet nichts.
- `npm run chaos -- [anzahl] [startwert]`: Partien mit zufälligen, aber erlaubten Antworten; `pruefePartie` (`tools/chaos.mjs`) prüft acht Eigenschaften. Neue Ereignisarten und Felder dort in `SICHT`/`FELDER` einordnen, sonst wird `test/chaos.test.mjs` rot.
- `npm run labor`: Regelvarianten in je 2000 Skript-Partien vergleichen (Tabelle + `ausgabe/labor.html`, kostet nichts). Befund in `docs/balance-labor.md`.
- `npm run statistik`: Siege nach Rolle aus `partien.jsonl` im Datenordner (eine Zeile je Mitspiel-Partie, `spiel/statistik.mjs` rein und browsertauglich, `spiel/partienspeicher.mjs` schreibt).
- `npm run spiele` / `-- --zuschauen`: echte Haiku-Aufrufe, Cent-Beträge. Nur nach Stefans OK starten.
- `node tools/zug.mjs <port> …`: mitspielen von der Kommandozeile (auch für Test-Agenten). `GET /verlauf?ab=n` liefert sichtbare Ereignisse als JSON, `GET /protokoll` (erst nach dem Ende, sonst 409) die Partie als Markdown aus `spiel/protokoll.mjs` (nur Öffentliches und am Ende Aufgedecktes, nie Hefte).
- Tester-Runde 31.10.: 10 Agenten mit Personas spielten je eine Partie (eigene Server 4810–4819 mit `XDG_DATA_HOME` je Agent). Feedback floss in v1.1 ein (geheime Abstimmung, Nacht-1-Schutz, Vorzeigen).

## Aufbau

- `spiel/partie.mjs`: Regeln. Jedes Ereignis hat `sichtbar` (wer es sehen darf); `verlaufFuer(name)` ist der Kontext einer Figur. Rollen, Platz, Nachtwahl, Prüfung, Beobachtungen und Untersuchungsergebnisse bleiben privat.
- `spiel/regeln.mjs`: Stellschrauben als ein Objekt (`STANDARD_REGELN` = heutiges Spiel). Server und Claude-Gehirn nutzen nur den Standard; Abweichungen (`neuePartie(..., { regeln })`) sind für `tools/labor.mjs`. Stichwahl und Schlussnacht sind in Browser und Claude-Prompt nicht eigens erklärt. Stromausfall (Tagesereignis): in Runde 1 trägt `sagt` den Absender `DUNKLE_STIMME`, den echten Sprecher kennt nur das private `im-dunkeln`; Server und Demo senden dann kein `tippt`.
- `spiel/welt.mjs`: die Wahrheit hinter dem Gerede: Orte, Weg des Schattens, Beobachtungen, Funde, Tagesereignisse, Untersuchungen. Alles, was daraus kommt, muss wahr sein (Tests prüfen das).
- `spiel/gehirn.mjs`: Claude-Gehirn (Systemprompt aus `prompts/` + `figuren/`, Werkzeuge je Phase, Rückfall bei Unsinn). Gleiche Schnittstelle wie `tools/skriptgehirne.mjs`.
- `spiel/claude.mjs`: Messages-API per fetch. Haiku 5.5: kein Prefill, keine temperature, `thinking: disabled` + `effort: low`, Refusal ist HTTP 200. Nullable Enums als `anyOf`, nicht `type: [..., 'null']`; bei `strict: true` kein `minimum`/`maximum`, stattdessen `enum`.
- `spiel/kosten.mjs`: Tageszähler mit Deckel. `spiel/schleife.mjs`: eine Schleife für alle Gehirne.
- `spiel/spurentafel.mjs`: Spurentafel als Text (Terminal, `zug.mjs --tafel`); gleiche Logik wie `merke`/`zeigeTafel` in `public/app.js`. Private Ereignisse (`platz`, `schatten-waehlt`, `pruefung`, `ergebnis`, `im-dunkeln`) tragen `wer`; Zuschauer und Geister sehen sie mit Namen, Figuren nur die eigenen.
- Browser-Demo: `public/lokal.js` spielt ohne Server mit `spiel/skriptgehirne.mjs` (auf Pages oder `?demo=1`). Alles, was `public/*.js` importiert, muss ohne `node:` auskommen; `tools/seite.mjs` baut `_site/` und bricht sonst ab. `tools/skriptgehirne.mjs` ist nur noch ein Re-Export.
- Übungspartie (`POST /partie {name, uebung: true}`, Knopf „Erklär’s mir“): Skript-Gehirne statt `gehirnFabrik`, die sechs mitgelieferten Figuren, `UEBUNG_STARTWERT` aus `spiel/tutorial.mjs` (Spieler ist Schüler, Nacht 1 mit Spur und Zeugen; `test/tutorial.test.mjs` prüft das), keine Hefte. Die Tipps (`HINWEISE`) zeigt `public/app.js` nur in der Übung, je einmal. Ändern sich Regeln oder Skript-Gehirne und der Test wird rot: neuen Startwert suchen.
- `spiel/lan.mjs` + `public/lan.js`: opt-in LAN-Modus (`--lan`/`NACHSITZEN_LAN=1`), bis 4 Menschen mit Beitrittscode und Token. Der Server hält je SSE-Leitung eine Sicht (`darfSehen`); LAN-Geräte erreichen nur Seite und `/lan/*`, nie Hefte, Figuren oder die Einzelpartie. LAN-Partien schreiben keine Hefte. Tests: `test/lan*.test.mjs` (zweiter Port auf 127.0.0.1 statt WLAN).
- `spiel/hefte.mjs`: Erinnerung über Partien (JSON je Figur unter `~/.local/share/nachsitzen/hefte/`). Die Hefte enthalten Urteile über Stefan; nie in Logs, Commits oder Screenshots.

## Regeln

- Harte Inhaltsgrenzen stehen in `prompts/system.md` (Tinte statt Blut, kein Suizid, nichts Sexuelles, keine echten Personen). Nie lockern.
- Der API-Schlüssel kommt nur aus Keychain oder Umgebung, nie in Dateien oder Logs.
- Neue Ereignisarten: `verlaufAlsText` in `gehirn.mjs` ergänzen und einen Sichtbarkeitstest schreiben.
- Commit-Autor `Stefan Paun <340585820+Stefan-Paun@users.noreply.github.com>`. Kein Remote bis Stefan es anlegt.
