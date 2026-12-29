// Eine Partie: Phasen, Ereignisse und wer was mitbekommt. Reine Logik, kein Netz, keine KI.
// Jedes Ereignis traegt `sichtbar`: die Namen, die es sehen duerfen. Daraus baut der Server
// den Gespraechsverlauf jeder einzelnen Figur (jede hat ihren eigenen Kontext).
// Seit M2.5 gibt es eine echte Nacht: Plaetze, Beobachtungen, Funde, Untersuchungen, Tagesereignisse.

import { STANDARD_REGELN, regelnMit } from './regeln.mjs'
import { verteileRollen, SCHATTEN, SCHLUESSEL, PETZE } from './rollen.mjs'
import { pultText } from './figurentext.mjs'
import { auswerten } from './abstimmung.mjs'
import { ORT_NAMEN, KLASSENBUCH, istOrt, beobachtungen, funde, tagesereignis, untersuchung, opferSatz } from './welt.mjs'

export const PHASEN = ['abend', 'nacht', 'morgen', 'diskussion', 'abstimmung', 'ergebnis', 'ende']
export const SPRECHRUNDEN = STANDARD_REGELN.sprechrunden        // Diskussionsrunden pro Tag (Hausmeister: 1)
export const MAX_NAECHTE = 10        // Notbremse gegen Endlosschleifen
export const PETZE_JEDE = STANDARD_REGELN.petzeJede         // die Petze erfaehrt nur jede n-te Nacht etwas (1 = jede Nacht; Balance, siehe docs/balance-petze.md)
export const MAX_UNTERSUCHUNGEN = STANDARD_REGELN.maxUntersuchungen  // pro Figur und Partie (sonst ist die Wahrheit zu billig)
export const DUNKLE_STIMME = 'Eine Stimme im Dunkeln'   // Absender im sichtbaren Ereignis waehrend des Stromausfalls

// `regeln`: Abweichungen vom Standard (spiel/regeln.mjs), nur fuer Labor und Tests. `petze`/`petzeJede`
// direkt in den Optionen gehen wie bisher und haben Vorrang (neu: petzeJede wird wie jede Regel geprueft, 1 bis 10).
export function neuePartie(namen, zufall, { spieler = null, menschen = null, petze = null, petzeJede, regeln = null } = {}) {
  const r = regelnMit({ ...regeln, ...(petze != null ? { petze } : {}), ...(petzeJede != null ? { petzeJede } : {}) })
  const rollen = verteileRollen(namen, zufall, { petze: r.petze, petzeAb: r.petzeAb })
  const p = {
    namen: [...namen],
    spieler,                          // Name der menschlichen Figur (oder null = nur KI)
    menschen: menschen ? [...menschen] : (spieler ? [spieler] : []),   // LAN-Modus: alle menschlichen Plaetze
    regeln: r,                        // eingefroren; Standard = STANDARD_REGELN
    rollen,
    lebende: [...namen],
    keller: [],                       // eingesperrt (Rolle oeffentlich bekannt)
    verschwunden: [],                 // vom Schatten geholt
    phase: 'abend',
    nacht: 0,
    runde: 0,                         // Sprechrunde innerhalb der Diskussion
    rundenHeute: r.sprechrunden,
    plaetze: {},                      // Nacht: name -> Ort
    nachtwahl: null,                  // Ziel des Schattens in dieser Nacht
    pruefung: null,                   // { wer, ziel, rolle } des Schluesseltraegers
    petzeJede: r.petzeJede,           // Rhythmus der Petze (Nacht 1, 1+n, 1+2n ...)
    petzeWahl: null,                  // { wer, ziel, rolle } der Petze in dieser Nacht (privat)
    letzteNacht: null,                // { plaetze, schatten, opfer } fuer Untersuchungen am Tag
    naechte: [],                      // alle Naechte, fuer die Wahrheit am Ende
    verwischt: false,                 // hat der Schatten heute Nacht seine Spur verwischt?
    verwischtBenutzt: false,          // nur einmal pro Partie
    untersucht: [],                   // wer heute schon untersucht hat
    untersuchungen: {},               // wie oft jede Figur in dieser Partie untersucht hat
    ergebnisse: {},                   // heutige Untersuchungsergebnisse je Figur (fuer Vorzeigen)
    vorgezeigt: [],                   // wer heute schon einen Beweis vorgezeigt hat
    offeneAbstimmung: false,          // Standard: geheim; die Glocke macht sie offen
    dunkel: false,                    // Stromausfall: in der ersten Gespraechsrunde spricht man ohne Namen
    imDunkeln: [],                    // wer im Dunkeln was gesagt hat (fuer die Wahrheit am Ende)
    stimmen: {},
    stichwahl: null,                  // Namen, die in der Stichwahl stehen (nur mit Regel gleichstand = 'stichwahl')
    ereignisse: [],
    sieger: null,                     // 'schueler' | 'schatten' | null
    zufall,
  }
  melde(p, 'start', { text: `Die Tür fällt ins Schloss. ${pultText(namen.length)} Pulte, eine Lampe.` })
  for (const name of namen) melde(p, 'rolle', { name, rolle: rollen[name] }, [name])
  return p
}

function melde(p, art, daten, sichtbar = null) {
  if ('sichtbar' in daten) throw new Error('Ereignisfeld "sichtbar" ist reserviert')
  p.ereignisse.push({ nr: p.ereignisse.length, nacht: p.nacht, phase: p.phase, art, ...daten, sichtbar: sichtbar ?? [...p.namen] })
}

export function schatten(p) { return p.namen.find((n) => p.rollen[n] === SCHATTEN) }
export function schluesseltraeger(p) { return p.namen.find((n) => p.rollen[n] === SCHLUESSEL) }
export function petze(p) { return p.namen.find((n) => p.rollen[n] === PETZE) }   // undefined ohne Petze
// Darf die Petze in dieser Nacht waehlen? (Nacht 1 immer, dann jede petzeJede-te)
export function petzeAktiv(p) { const x = petze(p); return !!x && lebt(p, x) && (p.nacht - 1) % p.petzeJede === 0 }
export function lebt(p, name) { return p.lebende.includes(name) }

// Verlauf aus Sicht einer Figur: nur, was sie sehen durfte.
export function verlaufFuer(p, name) {
  return p.ereignisse.filter((e) => e.sichtbar.includes(name))
}

function pruefePhase(p, ...erlaubt) {
  if (!erlaubt.includes(p.phase)) throw new Error(`Nicht erlaubt in Phase "${p.phase}" (erwartet: ${erlaubt.join('/')})`)
}

// --- Sprechen (Abend, Diskussion, laute Begruendung bei der Abstimmung) ------------------

export function sprechen(p, von, text, an = null, behauptet = null) {
  pruefePhase(p, 'abend', 'diskussion', 'abstimmung')
  if (!lebt(p, von)) throw new Error(`${von} ist nicht im Raum`)
  if (an && !lebt(p, an)) throw new Error(`${an} ist nicht im Raum`)
  if (behauptet && !istOrt(behauptet)) behauptet = null
  if (imDunkeln(p)) {
    // Stromausfall: alle hoeren den Satz, aber niemand sieht, wer spricht. Ansprechen geht nicht, und eine
    // Platzbehauptung laesst sich keinem Namen zuordnen. Nur der Sprecher selbst (und Geister) wissen, wer es war.
    const nr = p.ereignisse.length
    melde(p, 'sagt', { von: DUNKLE_STIMME, an: null, text, behauptet: null, dunkel: true }, [...p.lebende])
    melde(p, 'im-dunkeln', { wer: von, sagt: nr }, [von])
    p.imDunkeln.push({ nacht: p.nacht, von, text })
    return
  }
  melde(p, 'sagt', { von, an, text, behauptet }, [...p.lebende])   // behauptet = genannter eigener Nachtplatz (kann gelogen sein)
}

// Ist gerade Stromausfall? Nur in der ersten Gespraechsrunde des Tages.
export function imDunkeln(p) { return p.dunkel && p.phase === 'diskussion' && p.runde === 1 }

export function schweigen(p, von) {
  pruefePhase(p, 'abend', 'diskussion')
  if (!lebt(p, von)) throw new Error(`${von} ist nicht im Raum`)
  melde(p, 'schweigt', { von }, imDunkeln(p) ? [von] : [...p.lebende])   // im Dunkeln merkt niemand, wer schweigt
}

// --- Nacht -------------------------------------------------------------------------------

export function abendBeenden(p) {
  pruefePhase(p, 'abend')
  nachtBeginnen(p)
}

function nachtBeginnen(p) {
  p.nacht += 1
  p.phase = 'nacht'
  p.plaetze = {}
  p.nachtwahl = null
  p.pruefung = null
  p.petzeWahl = null
  p.stimmen = {}
  p.untersucht = []
  p.verwischt = false
  p.ergebnisse = {}
  p.vorgezeigt = []
  p.offeneAbstimmung = false
  p.stichwahl = null
  p.dunkel = false
  p.rundenHeute = p.regeln.sprechrunden
  melde(p, 'nacht', { text: 'Die Lampe erlischt. Jeder sucht sich einen Platz.' })
  if (p.nacht > MAX_NAECHTE) throw new Error('Zu viele Nächte - Spiellogik hängt')
}

// Jede lebende Figur stellt sich nachts irgendwohin. Nur sie selbst weiss, wo.
export function platzWaehlen(p, wer, ort) {
  pruefePhase(p, 'nacht')
  if (!lebt(p, wer)) throw new Error(`${wer} ist nicht im Raum`)
  if (!istOrt(ort)) throw new Error(`Kein Ort: ${ort}`)
  p.plaetze[wer] = ort
  melde(p, 'platz', { wer, ort }, [wer])
}

// Wen der Schatten heute holen darf: nicht sich selbst, und in Nacht 1 keinen Menschen
// (sonst erlebt ein neuer Spieler sein erstes Spiel nur als Zuschauer). Bleibt sonst niemand, gilt der Schutz nicht.
export function holbar(p) {
  const s = schatten(p)
  const alle = p.lebende.filter((n) => n !== s)
  const geschuetzt = (n) => p.nacht === 1 && (n === p.spieler || (p.menschen ?? []).includes(n))
  const frei = alle.filter((n) => !geschuetzt(n))
  return frei.length ? frei : alle
}

export function darfVerwischen(p) { return !p.verwischtBenutzt }

export function schattenWaehlt(p, ziel, verwischen = false) {
  pruefePhase(p, 'nacht')
  const s = schatten(p)
  if (!lebt(p, s)) throw new Error('Der Schatten ist nicht mehr im Spiel')
  if (!holbar(p).includes(ziel)) throw new Error(`Ungültiges Ziel: ${ziel}`)
  if (verwischen && !darfVerwischen(p)) throw new Error('Die Spur lässt sich nur einmal pro Partie verwischen')
  p.nachtwahl = ziel
  if (verwischen) { p.verwischt = true; p.verwischtBenutzt = true }
  melde(p, 'schatten-waehlt', { wer: s, ziel, verwischt: !!verwischen }, [s])
}

export function schluesselPrueft(p, ziel) {
  pruefePhase(p, 'nacht')
  const k = schluesseltraeger(p)
  if (!lebt(p, k)) throw new Error('Der Schlüsselträger ist nicht mehr im Spiel')
  if (ziel === k || !lebt(p, ziel)) throw new Error(`Ungültiges Ziel: ${ziel}`)
  const rolle = p.rollen[ziel]
  p.pruefung = { wer: k, ziel, rolle }
  melde(p, 'pruefung', { wer: k, ziel, istSchatten: rolle === SCHATTEN }, [k])
  return rolle === SCHATTEN
}

// Die Petze erfaehrt die Rolle einer lebenden Figur. Das Ereignis sieht nur sie selbst.
export function petzePrueft(p, ziel) {
  pruefePhase(p, 'nacht')
  const x = petze(p)
  if (!x) throw new Error('Es gibt keine Petze')
  if (!lebt(p, x)) throw new Error('Die Petze ist nicht mehr im Spiel')
  if (!petzeAktiv(p)) throw new Error('Die Petze setzt in dieser Nacht aus')
  if (p.petzeWahl) throw new Error('Die Petze hat heute schon gewählt')
  if (ziel === x || !lebt(p, ziel)) throw new Error(`Ungültiges Ziel: ${ziel}`)
  const rolle = p.rollen[ziel]
  p.petzeWahl = { wer: x, ziel, rolle }
  melde(p, 'petze-prueft', { wer: x, ziel, rolle }, [x])
  return rolle
}

export function morgen(p) {
  pruefePhase(p, 'nacht')
  if (!p.nachtwahl) throw new Error('Der Schatten hat noch nicht gewählt')
  if (lebt(p, schluesseltraeger(p)) && !p.pruefung) throw new Error('Der Schlüsselträger hat noch nicht geprüft')
  if (petzeAktiv(p) && !p.petzeWahl) throw new Error('Die Petze hat noch nicht gewählt')
  const ohnePlatz = p.lebende.filter((n) => !p.plaetze[n])
  if (ohnePlatz.length) throw new Error(`Ohne Platz: ${ohnePlatz.join(', ')}`)
  const s = schatten(p), opfer = p.nachtwahl
  const nacht = { nacht: p.nacht, plaetze: { ...p.plaetze }, schatten: s, opfer, verwischt: p.verwischt }
  p.letzteNacht = nacht
  p.naechte.push(nacht)

  // Was jeder mitbekommen hat (privat, wahr) - noch bevor das Opfer verschwindet
  const beob = beobachtungen({ ...nacht, lebende: p.lebende, zufall: p.zufall })   // nacht.verwischt steckt mit drin
  for (const [name, zeilen] of Object.entries(beob)) for (const b of zeilen) melde(p, 'beobachtung', { wer: name, ...b }, [name])

  p.lebende = p.lebende.filter((n) => n !== opfer)
  p.verschwunden.push(opfer)
  p.phase = 'morgen'
  melde(p, 'verschwunden', { name: opfer, ort: nacht.plaetze[opfer], text: opferSatz(opfer, nacht.plaetze[opfer], p.zufall) })
  if (siegPruefen(p)) return
  for (const f of funde({ ...nacht, zufall: p.zufall })) melde(p, 'fund', f)
  const ereignis = p.regeln.tagesereignisse ? tagesereignis({ ...nacht, zufall: p.zufall }) : null
  if (ereignis) {
    const { art, ...rest } = ereignis
    melde(p, art, rest)
    if (ereignis.art === 'hausmeister') p.rundenHeute = 1
    if (ereignis.art === 'glocke') p.offeneAbstimmung = true
    if (ereignis.art === 'stromausfall') p.dunkel = true
  }
  p.phase = 'diskussion'
  p.runde = 1
  melde(p, 'diskussion', { runde: 1, von: p.rundenHeute })
}

// --- Tag: untersuchen, reden, abstimmen -------------------------------------------------

export function untersuchungenUebrig(p, wer) { return Math.max(0, p.regeln.maxUntersuchungen - (p.untersuchungen[wer] || 0)) }

// Einmal pro Tag, hoechstens dreimal pro Partie, darf jede Figur einen Ort oder das Klassenbuch untersuchen.
export function untersuchen(p, wer, ort) {
  pruefePhase(p, 'diskussion')
  if (!lebt(p, wer)) throw new Error(`${wer} ist nicht im Raum`)
  if (p.untersucht.includes(wer)) throw new Error(`${wer} hat heute schon untersucht`)
  if (!untersuchungenUebrig(p, wer)) throw new Error(`${wer} hat in dieser Partie schon ${p.regeln.maxUntersuchungen}-mal untersucht`)
  if (ort !== KLASSENBUCH && !istOrt(ort)) throw new Error(`Kein Ort: ${ort}`)
  p.untersuchungen[wer] = (p.untersuchungen[wer] || 0) + 1
  p.untersucht.push(wer)
  const erg = untersuchung({ ort, ...p.letzteNacht, wer, zufall: p.zufall })
  p.ergebnisse[wer] = erg
  melde(p, 'untersucht', { von: wer, ort }, [...p.lebende])
  melde(p, 'ergebnis', { wer, ...erg }, [wer])
  return erg.text
}

// Das eigene Untersuchungsergebnis allen zeigen. Das Spiel buergt dafuer, dass es wahr ist.
export function vorzeigen(p, wer) {
  pruefePhase(p, 'diskussion', 'abstimmung')
  if (!lebt(p, wer)) throw new Error(`${wer} ist nicht im Raum`)
  const erg = p.ergebnisse[wer]
  if (!erg) throw new Error(`${wer} hat heute nichts untersucht`)
  if (p.vorgezeigt.includes(wer)) throw new Error(`${wer} hat das heute schon gezeigt`)
  p.vorgezeigt.push(wer)
  melde(p, 'beweis', { von: wer, ort: erg.ort, text: erg.text }, [...p.lebende])
  return erg
}

export function naechsteRunde(p) {
  pruefePhase(p, 'diskussion')
  if (p.dunkel) { p.dunkel = false; melde(p, 'licht', { text: 'Das Licht flackert wieder an. Ab jetzt sieht man wieder, wer spricht.' }) }
  if (p.runde >= p.rundenHeute) {
    p.phase = 'abstimmung'
    melde(p, 'abstimmung', { text: p.offeneAbstimmung ? 'Wer kommt in den Keller? Heute offen: Jeder sieht sofort, wer wie stimmt.' : 'Wer kommt in den Keller? Jeder schreibt seinen Namen auf einen Zettel, gezeigt wird erst am Ende.', offen: p.offeneAbstimmung })
  } else {
    p.runde += 1
    melde(p, 'diskussion', { runde: p.runde, von: p.rundenHeute })
  }
}

export function stimme(p, von, fuer) {
  pruefePhase(p, 'abstimmung')
  if (!lebt(p, von)) throw new Error(`${von} ist nicht im Raum`)
  if (fuer != null && (!lebt(p, fuer) || fuer === von)) throw new Error(`Ungültige Stimme von ${von} für ${fuer}`)
  if (fuer != null && p.stichwahl && !p.stichwahl.includes(fuer)) throw new Error(`${fuer} steht nicht in der Stichwahl`)
  p.stimmen[von] = fuer
  melde(p, 'stimme', { von, fuer }, p.offeneAbstimmung ? [...p.lebende] : [von])   // geheim: nur der Waehler sieht seinen Zettel
}

export function abstimmungSchliessen(p) {
  pruefePhase(p, 'abstimmung')
  const fehlt = p.lebende.filter((n) => !(n in p.stimmen))
  if (fehlt.length) throw new Error(`Es fehlen Stimmen von: ${fehlt.join(', ')}`)
  const erg = auswerten(p.stimmen, p.lebende)
  const sonderfall = erg.gleichstand && p.regeln.gleichstand !== 'niemand'
  const zurStichwahl = sonderfall && p.regeln.gleichstand === 'stichwahl' && !p.stichwahl
  if (!zurStichwahl) p.phase = 'ergebnis'   // vor dem Aufdecken, damit 'zettelwahl' die Phase 'ergebnis' traegt (wie immer)
  // Die Zettel werden aufgedeckt: alle Stimmen auf einmal
  melde(p, 'zettelwahl', { stimmen: { ...p.stimmen } })
  if (sonderfall) {
    const hoechste = Math.max(...Object.values(erg.zaehler))
    const gleiche = p.lebende.filter((n) => erg.zaehler[n] === hoechste)
    if (zurStichwahl) {
      // Zweite Runde nur unter den Gleichen; die Phase bleibt 'abstimmung', alle stimmen noch einmal
      p.stichwahl = gleiche
      p.stimmen = {}
      melde(p, 'abstimmung', { text: `Gleichstand zwischen ${gleiche.join(' und ')}. Stichwahl: Jeder stimmt noch einmal, nur für einen dieser Namen.`, offen: p.offeneAbstimmung, stichwahl: [...gleiche] })
      return { ...erg, stichwahl: [...gleiche] }
    }
    if (p.regeln.gleichstand === 'los') { erg.eingesperrt = p.zufall.aus(gleiche); erg.los = true }
  }
  if (erg.eingesperrt) {
    p.lebende = p.lebende.filter((n) => n !== erg.eingesperrt)
    p.keller.push(erg.eingesperrt)
    melde(p, 'eingesperrt', { name: erg.eingesperrt, rolle: p.rollen[erg.eingesperrt], zaehler: erg.zaehler, ...(erg.los ? { los: true } : {}) })
  } else {
    melde(p, 'niemand', { gleichstand: erg.gleichstand, zaehler: erg.zaehler })
  }
  if (siegPruefen(p, { nachAbstimmung: true })) return erg
  nachtBeginnen(p)
  return erg
}

// --- Sieg ------------------------------------------------------------------------------

function siegPruefen(p, { nachAbstimmung = false } = {}) {
  const s = schatten(p)
  let grund = null
  if (!lebt(p, s)) p.sieger = 'schueler'
  else if (p.lebende.length <= 2) p.sieger = 'schatten'
  // Regel schlussNacht: nach der letzten Abstimmung geht die Tuer auf, der Schatten ist entkommen
  else if (nachAbstimmung && p.regeln.schlussNacht && p.nacht >= p.regeln.schlussNacht) { p.sieger = 'schatten'; grund = 'schluss' }
  if (!p.sieger) return false
  p.phase = 'ende'
  melde(p, 'ende', { sieger: p.sieger, schatten: s, ...(grund ? { grund } : {}) })
  // Die Wahrheit: alle Rollen und wer in welcher Nacht wo stand
  melde(p, 'wahrheit', { rollen: { ...p.rollen }, naechte: p.naechte.map((n) => ({ nacht: n.nacht, plaetze: { ...n.plaetze }, schatten: n.schatten, opfer: n.opfer, verwischt: !!n.verwischt })), imDunkeln: p.imDunkeln.map((d) => ({ ...d })) })
  return true
}

// Kompakte Zusammenfassung fuer Anzeige und Hefte.
export function zusammenfassung(p) {
  return {
    naechte: p.nacht, sieger: p.sieger, schatten: schatten(p),
    verschwunden: [...p.verschwunden], keller: [...p.keller], uebrig: [...p.lebende],
  }
}

export { ORT_NAMEN, KLASSENBUCH }
