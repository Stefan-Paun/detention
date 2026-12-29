// Ungueltige Aktionen (falsche Phase, Ausgeschiedene, falsches Ziel, unbekannter Ort) werfen und lassen den Spielstand, wie er war.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zufall } from '../spiel/zufall.mjs'
import * as P from '../spiel/partie.mjs'
import { spieleChaos } from '../tools/chaos.mjs'

// Zufall, der mitzaehlt: auch ein verbrauchter Wurf waere eine Aenderung (die Partie liefe danach anders)
function zaehlenderZufall(startwert) {
  const z = zufall(startwert), stand = { wuerfe: 0 }
  const mit = Object.fromEntries(Object.entries(z).map(([k, f]) => [k, (...a) => { stand.wuerfe += 1; return f(...a) }]))
  return { z: mit, stand }
}
// Ereignisse werden nur angehaengt: Anzahl und letztes Ereignis genuegen
const abdruck = (p, stand) => JSON.stringify([{ ...p, ereignisse: null, zufall: null }, p.ereignisse.length, p.ereignisse.at(-1), stand.wuerfe])

// Alles, was im jetzigen Zustand verboten ist: [Beschreibung, Aufruf]
function verboten(p) {
  const s = P.schatten(p), k = P.schluesseltraeger(p), x = P.petze(p)
  const [a, b] = p.lebende
  const weg = [...p.verschwunden, ...p.keller][0] ?? 'Niemand'   // ausgeschieden oder nie dabei
  const l = []
  const nur = (phasen, was, f) => { if (!phasen.includes(p.phase)) l.push([`${was} in falscher Phase`, f]) }
  nur(['abend', 'diskussion', 'abstimmung'], 'sprechen', () => P.sprechen(p, a, 'Hallo.'))
  nur(['abend', 'diskussion'], 'schweigen', () => P.schweigen(p, a))
  nur(['abend'], 'abendBeenden', () => P.abendBeenden(p))
  nur(['nacht'], 'platzWaehlen', () => P.platzWaehlen(p, a, 'Tür'))
  nur(['nacht'], 'schattenWaehlt', () => P.schattenWaehlt(p, p.lebende.find((n) => n !== s), true))
  nur(['nacht'], 'schluesselPrueft', () => P.schluesselPrueft(p, p.lebende.find((n) => n !== k)))
  nur(['nacht'], 'petzePrueft', () => P.petzePrueft(p, p.lebende.find((n) => n !== x)))
  nur(['nacht'], 'morgen', () => P.morgen(p))
  nur(['diskussion'], 'untersuchen', () => P.untersuchen(p, a, 'Tür'))
  nur(['diskussion', 'abstimmung'], 'vorzeigen', () => P.vorzeigen(p, a))
  nur(['diskussion'], 'naechsteRunde', () => P.naechsteRunde(p))
  nur(['abstimmung'], 'stimme', () => P.stimme(p, a, b))
  nur(['abstimmung'], 'abstimmungSchliessen', () => P.abstimmungSchliessen(p))

  for (const wer of [weg, 'Unbekannt']) {
    l.push([`${wer} spricht`, () => P.sprechen(p, wer, 'Hallo.')], [`${wer} wird angesprochen`, () => P.sprechen(p, a, 'Hallo.', wer)])
    l.push([`${wer} schweigt`, () => P.schweigen(p, wer)], [`${wer} waehlt einen Platz`, () => P.platzWaehlen(p, wer, 'Tür')])
    l.push([`Schatten holt ${wer}`, () => P.schattenWaehlt(p, wer, true)], [`Schluessel prueft ${wer}`, () => P.schluesselPrueft(p, wer)], [`Petze fragt ${wer}`, () => P.petzePrueft(p, wer)])
    l.push([`${wer} untersucht`, () => P.untersuchen(p, wer, 'Tür')], [`${wer} zeigt vor`, () => P.vorzeigen(p, wer)])
    l.push([`${wer} stimmt ab`, () => P.stimme(p, wer, a)], [`Stimme fuer ${wer}`, () => P.stimme(p, a, wer)])
  }
  for (const n of p.lebende) {
    l.push([`${n}: unbekannter Platz`, () => P.platzWaehlen(p, n, 'Dach')], [`${n}: Klassenbuch ist kein Platz`, () => P.platzWaehlen(p, n, P.KLASSENBUCH)])
    l.push([`${n}: unbekannter Untersuchungsort`, () => P.untersuchen(p, n, 'Dach')], [`${n}: Untersuchung ohne Ort`, () => P.untersuchen(p, n, undefined)])
    l.push([`${n} stimmt fuer sich`, () => P.stimme(p, n, n)])
    if (p.untersucht.includes(n) || !P.untersuchungenUebrig(p, n)) l.push([`${n} untersucht zu oft`, () => P.untersuchen(p, n, 'Tür')])
    if (!p.ergebnisse[n] || p.vorgezeigt.includes(n)) l.push([`${n} zeigt ohne (neues) Ergebnis vor`, () => P.vorzeigen(p, n)])
    if (p.stichwahl && !p.stichwahl.includes(n)) l.push([`${n} steht nicht in der Stichwahl`, () => P.stimme(p, p.lebende.find((m) => m !== n), n)])
    if (!P.holbar(p).includes(n)) l.push([`Schatten darf ${n} nicht holen`, () => P.schattenWaehlt(p, n, true)])
  }
  l.push(['Schluessel prueft sich selbst', () => P.schluesselPrueft(p, k)], ['Petze fragt nach sich selbst', () => P.petzePrueft(p, x)])
  // Ausgeschiedene Rollen handeln nicht mehr, auch nicht mit einem gueltigen Ziel
  if (!P.lebt(p, k)) l.push(['ausgeschiedener Schluesseltraeger prueft', () => P.schluesselPrueft(p, a)])
  if (x && !P.lebt(p, x)) l.push(['ausgeschiedene Petze fragt', () => P.petzePrueft(p, a)])
  if (p.verwischtBenutzt) l.push(['zweites Verwischen', () => P.schattenWaehlt(p, P.holbar(p)[0], true)])
  if (!P.petzeAktiv(p) || p.petzeWahl) l.push(['Petze ist nicht dran', () => P.petzePrueft(p, p.lebende.find((n) => n !== x))])
  if (p.phase === 'nacht' && (!p.nachtwahl || (P.lebt(p, k) && !p.pruefung) || (P.petzeAktiv(p) && !p.petzeWahl) || p.lebende.some((n) => !p.plaetze[n]))) l.push(['Morgen zu frueh', () => P.morgen(p)])
  if (p.phase === 'abstimmung' && p.lebende.some((n) => !(n in p.stimmen))) l.push(['Abstimmung zu frueh geschlossen', () => P.abstimmungSchliessen(p)])
  return l
}

test('Ungueltige Aktionen werfen in jeder Lage und aendern nichts am Spielstand', async () => {
  const phasen = new Set()
  let versuche = 0
  for (let w = 1; w <= 40; w++) {
    const { z, stand } = zaehlenderZufall(w)
    const beobachter = (e, p) => {
      if (e !== p.ereignisse.at(-1)) return     // die Schleife meldet mehrere Ereignisse nach, der Stand gehoert zum letzten
      phasen.add(p.phase)
      const vorher = abdruck(p, stand)
      for (const [was, aufruf] of verboten(p)) {
        versuche += 1
        const wo = `Startwert ${w}, Phase ${p.phase}, Ereignis ${e.nr}: ${was}`
        assert.throws(aufruf, Error, `${wo} wirft nicht`)
        assert.equal(abdruck(p, stand), vorher, `${wo} aendert den Spielstand`)
      }
    }
    await spieleChaos(w, { partieZufall: z, beobachter })
  }
  assert.deepEqual([...phasen].sort(), ['abend', 'abstimmung', 'diskussion', 'ende', 'nacht'])
  assert.ok(versuche > 10000, `nur ${versuche} Versuche`)
})

// Partie bis zur ersten Diskussion
function bisDiskussion() {
  const p = P.neuePartie(['Mira', 'Jonas', 'Lea', 'Tarik', 'Nora'], zufall(1), { regeln: { tagesereignisse: false } })
  P.abendBeenden(p)
  const k = P.schluesseltraeger(p)
  for (const n of p.lebende) P.platzWaehlen(p, n, 'Tafel')
  P.schattenWaehlt(p, P.holbar(p)[0]); P.schluesselPrueft(p, p.lebende.find((n) => n !== k)); P.morgen(p)
  return p
}

test('Untersuchen: ein unbekannter Ort kostet keine Untersuchung', () => {
  const p = bisDiskussion(), wer = p.lebende[0]
  assert.throws(() => P.untersuchen(p, wer, 'Dachboden'), /Kein Ort/)
  assert.equal(P.untersuchungenUebrig(p, wer), P.MAX_UNTERSUCHUNGEN)
  P.untersuchen(p, wer, 'Tafel')
  assert.equal(P.untersuchungenUebrig(p, wer), P.MAX_UNTERSUCHUNGEN - 1)
})

test('Schweigen: Ausgeschiedene koennen nicht schweigen, sie sind nicht im Raum', () => {
  const p = bisDiskussion()
  assert.throws(() => P.schweigen(p, p.verschwunden[0]), /nicht im Raum/)
})
