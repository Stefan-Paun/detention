// Die Spielschleife: treibt eine Partie mit beliebigen Gehirnen (Skript, Claude, Mensch) bis zum Ende.
// Gehirne duerfen synchron oder async sein. `beobachter` bekommt jedes neue Ereignis (fuer Terminal/Browser).
//
// Gehirn-Schnittstelle (alle mit (sicht, lebende[, extra])):
//   abend -> { text, an }            diskussion -> { art: 'sagt'|'schweigt', text?, an? }
//   nacht -> { platz, ziel? }        (Schatten: ziel = wen holen, aus extra.ziele; Schluesseltraeger: ziel = wen pruefen;
//                                    Petze: ziel = wessen Rolle sie erfahren will; merkePruefung(ziel, istSchatten) und merkePetze(ziel, rolle) sind optional)
//   untersuchen -> { ort } | null    (Ort oder 'Klassenbuch', einmal pro Tag, nur Runde 1)
//   zeigen -> boolean                (optional: das eigene Untersuchungsergebnis allen vorzeigen)
//   abstimmung -> { fuer }           (geheim; Stimmen werden erst am Ende aufgedeckt; extra.kandidaten nur in einer
//                                    Stichwahl, Regel gleichstand = 'stichwahl': wer dann jemand anderen nennt, enthaelt sich)

import * as P from './partie.mjs'
import { ORT_NAMEN, KLASSENBUCH, behauptungAus } from './welt.mjs'

// `abbruch()` (optional): liefert true, sobald die Partie nicht mehr gebraucht wird (z. B. neue Partie gestartet).
// Geprueft wird vor jedem Gehirn-Aufruf, vor jeder Meldung und nach jeder Pause; dann wirft die Schleife
// `Partie abgebrochen`, ohne weitere (kostenpflichtige) Aufrufe zu starten.
export async function spieleBisZumEnde(p, gehirne, { zufall, beobachter = () => {}, pause: pause0 = async () => {}, abbruch = () => false } = {}) {
  const pruefe = () => { if (abbruch()) throw new Error('Partie abgebrochen') }
  const pause = async () => { pruefe(); await pause0(); pruefe() }
  let gesehen = 0
  const melde = () => { pruefe(); for (; gesehen < p.ereignisse.length; gesehen++) beobachter(p.ereignisse[gesehen], p) }
  // sicht(n) steht als Argument vor jedem Gehirn-Aufruf: hier greift die Bremse zuerst
  const sicht = (n) => { pruefe(); return P.verlaufFuer(p, n) }
  melde()

  if (p.phase === 'abend') {
    for (const n of zufall.mischen(p.lebende)) {
      const a = await gehirne[n].abend(sicht(n), p.lebende)
      P.sprechen(p, n, a.text, a.an ?? null, a.behauptet ?? behauptungAus(a.text)); melde(); await pause()
    }
    P.abendBeenden(p); melde()
  }

  while (p.phase !== 'ende') {
    if (p.phase === 'nacht') {
      const s = P.schatten(p), k = P.schluesseltraeger(p), x = P.petze(p)
      for (const n of zufall.mischen(p.lebende)) {
        const ziele = n === s ? P.holbar(p) : p.lebende.filter((x) => x !== n)
        const a = await gehirne[n].nacht(sicht(n), p.lebende, { orte: ORT_NAMEN, ziele, verwischen: n === s && P.darfVerwischen(p), petzeAktiv: P.petzeAktiv(p) })
        P.platzWaehlen(p, n, a.platz)
        if (n === s) P.schattenWaehlt(p, a.ziel, !!a.verwischen && P.darfVerwischen(p))
        // Erst pruefen, dann merken: in `merke?.(…, pruefe())` entfiele ohne die optionale Methode auch die Pruefung
        else if (n === k) { const istSchatten = P.schluesselPrueft(p, a.ziel); gehirne[k].merkePruefung?.(a.ziel, istSchatten) }
        else if (n === x && P.petzeAktiv(p)) { const rolle = P.petzePrueft(p, a.ziel); gehirne[x].merkePetze?.(a.ziel, rolle) }
        melde()
      }
      P.morgen(p); melde(); await pause()
      if (p.phase === 'ende') break
    }
    if (p.phase === 'diskussion') {
      // Runde 1 beginnt mit den Untersuchungen
      for (const n of zufall.mischen(p.lebende)) {
        const uebrig = P.untersuchungenUebrig(p, n)
        if (!uebrig) continue
        const u = await gehirne[n].untersuchen?.(sicht(n), p.lebende, { orte: [...ORT_NAMEN, KLASSENBUCH], uebrig })
        if (u?.ort) { P.untersuchen(p, n, u.ort); melde(); await pause() }
      }
      // Wer will sein Ergebnis vorzeigen? (das Spiel buergt fuer die Wahrheit)
      for (const n of zufall.mischen(p.lebende)) {
        if (!p.ergebnisse[n] || !gehirne[n].zeigen) continue
        if (await gehirne[n].zeigen(sicht(n), p.lebende, { ergebnis: p.ergebnisse[n] })) { P.vorzeigen(p, n); melde(); await pause() }
      }
      while (p.phase === 'diskussion') {
        // Reihenfolge: zufaellig, aber wer direkt angesprochen wurde, antwortet als Naechster
        const reihe = zufall.mischen(p.lebende)
        const dran = new Set()
        while (reihe.length && p.phase === 'diskussion') {
          const n = reihe.shift()
          if (dran.has(n)) continue
          dran.add(n)
          const a = await gehirne[n].diskussion(sicht(n), p.lebende)
          if (a.art === 'schweigt') P.schweigen(p, n); else P.sprechen(p, n, a.text, a.an ?? null, a.behauptet ?? behauptungAus(a.text))   // Rueckfall: Platz aus dem Satz lesen
          melde(); await pause()
          if (a.art === 'sagt' && a.an && !P.imDunkeln(p) && reihe.includes(a.an)) { reihe.splice(reihe.indexOf(a.an), 1); reihe.unshift(a.an) }   // im Dunkeln spricht niemand jemanden an
        }
        P.naechsteRunde(p); melde()
      }
    }
    if (p.phase === 'abstimmung') {
      for (const n of zufall.mischen(p.lebende)) {
        const kandidaten = p.stichwahl
        const a = await (kandidaten ? gehirne[n].abstimmung(sicht(n), p.lebende, { kandidaten: [...kandidaten] }) : gehirne[n].abstimmung(sicht(n), p.lebende))
        const fuer = a.fuer ?? null
        P.stimme(p, n, kandidaten && !kandidaten.includes(fuer) ? null : fuer); melde()
      }
      P.abstimmungSchliessen(p); melde()
    }
  }
  return p
}
