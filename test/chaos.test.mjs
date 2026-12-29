// Chaos-Partien: zufaellige, aber erlaubte Antworten; danach pruefen acht Eigenschaften die ganze Partie (tools/chaos.mjs).
// Zu jeder Eigenschaft gibt es Gegenproben: eine von Hand verfaelschte Partie muss gemeldet werden.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as P from '../spiel/partie.mjs'
import { SCHATTEN } from '../spiel/rollen.mjs'
import { zufall } from '../spiel/zufall.mjs'
import { spieleBisZumEnde } from '../spiel/schleife.mjs'
import { aufstellung, chaosGehirn, chaosLauf, fundZeile, pruefePartie, spieleChaos, EIGENSCHAFTEN } from '../tools/chaos.mjs'

test('Chaos: 1000 Partien verletzen keine Eigenschaft und treffen die seltenen Faelle', async () => {
  const { funde, zaehler } = await chaosLauf(1000)
  assert.deepEqual(funde.slice(0, 5).map(fundZeile), [])
  for (const n of [4, 5, 6, 7, 8]) assert.ok(zaehler[`${n} Figuren`] > 100, `${n} Figuren kommen zu selten vor`)
  for (const k of ['Sieg schueler', 'Sieg schatten', 'Spur verwischt', 'alle am selben Platz', 'alle enthalten sich', 'Stromausfall', 'offene Abstimmung', 'Beweis vorgezeigt', 'Stichwahl', 'Los entscheidet', 'Schlussnacht', 'Petze fragt', 'Mensch geht in Nacht 1']) {
    assert.ok(zaehler[k] >= 10, `„${k}“ kommt nur ${zaehler[k] ?? 0}-mal vor`)
  }
})

test('Chaos: derselbe Startwert gibt dieselbe Partie', async () => {
  const a = await spieleChaos(77), b = await spieleChaos(77)
  assert.deepEqual(a.ereignisse, b.ereignisse)
  assert.deepEqual(aufstellung(77), aufstellung(77))
})

test('Chaos-Gehirn waehlt nur aus den angebotenen Listen', () => {
  const lebende = ['Mira', 'Jonas', 'Lea'], orte = ['Tür', 'Tafel']
  for (let s = 0; s < 200; s++) {
    const g = chaosGehirn('Mira', SCHATTEN, zufall(s))
    const n = g.nacht([], lebende, { orte, ziele: ['Lea'], verwischen: false })
    assert.ok(orte.includes(n.platz)); assert.equal(n.ziel, 'Lea'); assert.equal(n.verwischen, false)
    const d = g.diskussion([], lebende)
    if (d.an) assert.ok(['Jonas', 'Lea'].includes(d.an))
    assert.ok([null, 'Jonas', 'Lea'].includes(g.abstimmung([], lebende).fuer))
    assert.ok([null, 'Jonas'].includes(g.abstimmung([], lebende, { kandidaten: ['Mira', 'Jonas'] }).fuer))
    assert.ok([null, ...orte].includes(g.untersuchen([], lebende, { orte })?.ort ?? null))
  }
})

test('Schleife: ohne merkePruefung/merkePetze wird trotzdem geprueft (beide sind optional)', async () => {
  const namen = ['Mira', 'Jonas', 'Lea', 'Tarik', 'Nora', 'Sam', 'Stefan']
  const p = P.neuePartie(namen, zufall(3))
  const g = Object.fromEntries(namen.map((n) => [n, chaosGehirn(n, p.rollen[n], zufall(4))]))
  assert.equal(g.Mira.merkePruefung, undefined); assert.equal(g.Mira.merkePetze, undefined)
  await spieleBisZumEnde(p, g, { zufall: zufall(5) })
  assert.ok(p.ereignisse.some((e) => e.art === 'pruefung'))
  assert.ok(p.ereignisse.some((e) => e.art === 'petze-prueft'))
})

// --- Gegenproben ---------------------------------------------------------------------------

// Erste saubere Chaos-Partie, die `passt` erfuellt, als Kopie zum Verfaelschen
async function partieMit(passt) {
  for (let s = 1; s < 3000; s++) {
    const p = await spieleChaos(s)
    if (!passt(p)) continue
    const { zufall: _, ...rest } = p
    return structuredClone(rest)
  }
  throw new Error('kein Startwert passt')
}
const erstes = (p, art, ok = () => true) => p.ereignisse.find((e) => e.art === art && ok(e))
const hat = (art, ok) => (p) => !!erstes(p, art, ok)
const nachtVon = (p, e) => p.naechte.find((n) => n.nacht === e.nacht)
const andererOrt = (ort) => P.ORT_NAMEN.find((o) => o !== ort)
const fremder = (p, e) => p.namen.find((n) => !e.sichtbar.includes(n))
const tagVorbei = (p) => p.naechte.length >= 2
// Fuegt ein Ereignis ein und nummeriert neu, damit nicht nur Eigenschaft 8 anschlaegt
function einfuegen(p, i, e) { p.ereignisse.splice(i, 0, structuredClone(e)); p.ereignisse.forEach((x, k) => { x.nr = k }) }

const privat = (art, ok) => [3, `${art} ist fuer andere sichtbar`, hat(art, ok), (p) => { const e = erstes(p, art, ok); e.sichtbar.push(fremder(p, e)) }]

const GEGENPROBEN = [
  [1, 'falscher Sieger', () => true, (p) => { p.sieger = p.sieger === 'schatten' ? 'schueler' : 'schatten' }],
  [1, 'falscher Sieger, auch im Ereignis', () => true, (p) => { p.sieger = erstes(p, 'ende').sieger = p.sieger === 'schatten' ? 'schueler' : 'schatten' }],
  [1, 'nicht zu Ende', () => true, (p) => { p.phase = 'diskussion' }],
  [1, 'zu viele Naechte', () => true, (p) => { p.nacht = P.MAX_NAECHTE + 1 }],
  [1, 'zwei Enden', () => true, (p) => { p.ereignisse.push({ ...erstes(p, 'ende'), nr: p.ereignisse.length }) }],
  [1, 'zwei Schatten', () => true, (p) => { p.rollen[p.namen.find((n) => p.rollen[n] !== SCHATTEN)] = SCHATTEN }],
  [1, 'nach der Entscheidung wird weitergeredet', (p) => p.naechte.at(-1).nacht === p.nacht && p.ereignisse.at(-3).art === 'verschwunden', (p) => { einfuegen(p, p.ereignisse.length - 2, { ...erstes(p, 'diskussion') ?? erstes(p, 'nacht'), art: 'diskussion', runde: 1 }) }],
  [1, 'Schlussnacht uebergangen', tagVorbei, (p) => { p.regeln = { ...p.regeln, schlussNacht: 1 } }],
  [1, 'falscher Grund', (p) => !erstes(p, 'ende').grund, (p) => { erstes(p, 'ende').grund = 'schluss' }],
  [2, 'eine Figur fehlt', () => true, (p) => { p.verschwunden.pop() }],
  [2, 'eine Figur steht doppelt', () => true, (p) => { p.keller.push(p.verschwunden[0]) }],
  [2, 'eine Figur steht am falschen Ort', () => true, (p) => { p.keller.push(p.verschwunden.pop()) }],
  [2, 'jemand verschwindet zweimal', tagVorbei, (p) => { const [a, b] = p.ereignisse.filter((e) => e.art === 'verschwunden'); b.name = a.name }],
  ...['rolle', 'platz', 'schatten-waehlt', 'pruefung', 'petze-prueft', 'beobachtung', 'ergebnis', 'im-dunkeln'].map((a) => privat(a)),
  [3, 'geheime Stimme ist sichtbar', hat('stimme', (e) => e.sichtbar.length === 1), (p) => { const e = erstes(p, 'stimme', (x) => x.sichtbar.length === 1); e.sichtbar.push(fremder(p, e)) }],
  [3, 'Schweigen im Stromausfall ist sichtbar', hat('schweigt', (e) => e.phase === 'diskussion' && e.sichtbar.length === 1), (p) => { const e = erstes(p, 'schweigt', (x) => x.sichtbar.length === 1); e.sichtbar.push(fremder(p, e)) }],
  [3, 'Privates gehoert jemand anderem', hat('beobachtung'), (p) => { const e = erstes(p, 'beobachtung'); e.sichtbar = [fremder(p, e)] }],
  [3, 'Ausgeschiedene hoeren mit', hat('sagt', (e) => e.phase === 'diskussion'), (p) => { const e = erstes(p, 'sagt', (x) => x.phase === 'diskussion'); e.sichtbar.push(fremder(p, e)) }],
  [3, 'Privates in einem oeffentlichen Ereignis', () => true, (p) => { erstes(p, 'nacht').rollen = { ...p.rollen } }],
  [3, 'unbekannte Ereignisart', () => true, (p) => { erstes(p, 'nacht').art = 'neuigkeit' }],
  [3, 'Ereignisart heisst wie eine Objekt-Eigenschaft', () => true, (p) => { erstes(p, 'nacht').art = 'constructor' }],
  [4, 'gesehen: falscher Ort', hat('beobachtung', (e) => e.typ === 'gesehen'), (p) => { const e = erstes(p, 'beobachtung', (x) => x.typ === 'gesehen'); e.ort = andererOrt(e.ort) }],
  [4, 'gesehen: Text luegt', hat('beobachtung', (e) => e.typ === 'gesehen'), (p) => { const e = erstes(p, 'beobachtung', (x) => x.typ === 'gesehen'); e.text = `Du hast gesehen: ${e.wer} stand dort.` }],
  [4, 'Fenster: jemand fehlt', hat('beobachtung', (e) => e.namen?.length), (p) => { erstes(p, 'beobachtung', (e) => e.namen?.length).namen.pop() }],
  [4, 'Schritte: falsche Richtung', hat('beobachtung', (e) => e.typ === 'schritte'), (p) => { const e = erstes(p, 'beobachtung', (x) => x.typ === 'schritte'); e.richtung = e.richtung === 'tuer' ? 'fenster' : 'tuer' }],
  [4, 'Bewegung: falscher Ort', hat('beobachtung', (e) => e.typ === 'bewegung' && !e.durchgang), (p) => { const e = erstes(p, 'beobachtung', (x) => x.typ === 'bewegung' && !x.durchgang); e.ort = andererOrt(e.ort) }],
  [4, 'Bewegung: niemand ging durch', hat('beobachtung', (e) => e.durchgang), (p) => { const e = erstes(p, 'beobachtung', (x) => x.durchgang); e.ort = 'Tür' }],
  [4, 'nichts gesehen, obwohl jemand da war', hat('beobachtung', (e) => e.typ === 'gesehen'), (p) => { erstes(p, 'beobachtung', (e) => e.typ === 'gesehen').typ = 'nichts' }],
  [4, 'Beobachtung mit unbekanntem Typ', () => true, (p) => { erstes(p, 'beobachtung').typ = 'geruch' }],
  [4, 'Spur: falsche Richtung', hat('fund', (e) => e.typ === 'spur' && !e.verwischt), (p) => { const e = erstes(p, 'fund', (x) => x.typ === 'spur' && !x.verwischt); e.richtung = e.richtung === 'tuer' ? 'fenster' : 'tuer' }],
  [4, 'Spur: Richtung trotz Verwischen', hat('fund', (e) => e.verwischt), (p) => { erstes(p, 'fund', (e) => e.verwischt).richtung = 'tuer' }],
  [4, 'Spur fehlt', hat('fund', (e) => e.typ === 'spur'), (p) => { p.ereignisse.splice(p.ereignisse.indexOf(erstes(p, 'fund', (e) => e.typ === 'spur')), 1); p.ereignisse.forEach((x, k) => { x.nr = k }) }],
  [4, 'Kreidestaub am falschen Ort', hat('fund', (e) => e.typ === 'staub'), (p) => { const e = erstes(p, 'fund', (x) => x.typ === 'staub'); e.ort = nachtVon(p, e).plaetze[nachtVon(p, e).opfer] }],
  [4, 'Notiz: falsche Seite', hat('fund', (e) => e.typ === 'notiz'), (p) => { const e = erstes(p, 'fund', (x) => x.typ === 'notiz'); e.richtung = e.richtung === 'tuer' ? 'fenster' : 'tuer' }],
  [4, 'Zettel nennt den Platz des Schattens', hat('zettel'), (p) => { const e = erstes(p, 'zettel'); e.ort = nachtVon(p, e).plaetze[P.schatten(p)] }],
  [4, 'Ergebnis: jemand fehlt', hat('ergebnis', (e) => e.namen?.length), (p) => { erstes(p, 'ergebnis', (e) => e.namen?.length).namen.pop() }],
  [4, 'Ergebnis: falscher Durchgang', hat('ergebnis', (e) => 'durchgang' in e), (p) => { const e = erstes(p, 'ergebnis', (x) => 'durchgang' in x); e.durchgang = !e.durchgang }],
  [4, 'Klassenbuch luegt', hat('ergebnis', (e) => e.platz), (p) => { const e = erstes(p, 'ergebnis', (x) => x.platz); e.platz = andererOrt(e.platz) }],
  [4, 'Beweis weicht vom Ergebnis ab', hat('beweis'), (p) => { erstes(p, 'beweis').text = 'Hier stand niemand.' }],
  [4, 'echte Plaetze nachtraeglich geaendert', () => true, (p) => { const n = p.naechte[0]; n.plaetze[n.opfer] = andererOrt(n.plaetze[n.opfer]) }],
  [4, 'Text: Fenster nennt eine Figur zu viel', hat('beobachtung', (e) => e.typ === 'gesehen-alle'), (p) => { const e = erstes(p, 'beobachtung', (x) => x.typ === 'gesehen-alle'); e.text += ` ${e.wer}` }],
  [4, 'Text: Spur nennt falsche Plaetze', hat('fund', (e) => ['tuer', 'fenster'].includes(e.richtung) && e.typ === 'spur'), (p) => { const e = erstes(p, 'fund', (x) => ['tuer', 'fenster'].includes(x.richtung) && x.typ === 'spur'); e.text = e.text.replace(/[^:]*$/, ` ${e.ort}.`) }],
  [4, 'Text: Kreidestaub beschreibt einen anderen Platz', hat('fund', (e) => e.typ === 'staub'), (p) => { erstes(p, 'fund', (e) => e.typ === 'staub').text = 'Kreidestaub auf der Türschwelle.' }],
  [4, 'Text: Untersuchung nennt eine Figur zu viel', hat('ergebnis', (e) => e.namen), (p) => { const e = erstes(p, 'ergebnis', (x) => x.namen); e.text += ` ${Object.keys(nachtVon(p, e).plaetze).find((n) => !e.namen.includes(n)) ?? 'niemand'}` }],
  [4, 'Text: Untersuchung beschreibt einen anderen Platz', hat('ergebnis', (e) => e.namen), (p) => { const e = erstes(p, 'ergebnis', (x) => x.namen); e.text = `Woanders. ${e.text}` }],
  [4, 'Text: Opfer verschwindet woanders', () => true, (p) => { const e = erstes(p, 'verschwunden'); e.text += e.ort === 'Tür' ? ' am Fenster' : ' bei der Tür' }],
  [4, 'Pruefung luegt', hat('pruefung'), (p) => { const e = erstes(p, 'pruefung'); e.istSchatten = !e.istSchatten }],
  [4, 'Wahrheit am Ende nennt falsche Rollen', () => true, (p) => { erstes(p, 'wahrheit').rollen[p.namen[0]] = 'hausmeister' }],
  [5, 'zweimal verwischt', (p) => tagVorbei(p) && p.naechte.some((n) => n.verwischt), (p) => { for (const e of p.ereignisse) if (e.art === 'schatten-waehlt') e.verwischt = true }],
  [5, 'zweimal am Tag untersucht', hat('untersucht'), (p) => { const e = erstes(p, 'untersucht'); einfuegen(p, e.nr, e) }],
  [5, 'zu oft untersucht', (p) => hat('untersucht')(p) && p.regeln.maxUntersuchungen > 0, (p) => { p.regeln = { ...p.regeln, maxUntersuchungen: 0 } }],
  [5, 'Beweis ohne eigenes Ergebnis', (p) => hat('beweis')(p) && p.lebende.length > 0, (p) => { const e = erstes(p, 'beweis'); e.von = e.sichtbar.find((n) => !p.ereignisse.some((x) => x.art === 'untersucht' && x.nacht === e.nacht && x.von === n)) ?? 'niemand' }],
  [5, 'zweimal vorgezeigt', hat('beweis'), (p) => { const e = erstes(p, 'beweis'); einfuegen(p, e.nr, e) }],
  [6, 'Mensch verschwindet in Nacht 1 (spieler)', () => true, (p) => { p.spieler = p.naechte[0].opfer; p.menschen = [] }],
  [6, 'Mensch verschwindet in Nacht 1 (menschen)', () => true, (p) => { p.spieler = null; p.menschen = [p.naechte[0].opfer, P.schatten(p)] }],
  [7, 'echter Name im Dunkeln', hat('sagt', (e) => e.dunkel), (p) => { const e = erstes(p, 'sagt', (x) => x.dunkel); e.von = e.sichtbar[0] }],
  [7, 'Name in einem neuen Feld', hat('sagt', (e) => e.dunkel), (p) => { const e = erstes(p, 'sagt', (x) => x.dunkel); e.sprecher = e.sichtbar[0] }],
  [7, 'Anrede im Dunkeln', hat('sagt', (e) => e.dunkel), (p) => { const e = erstes(p, 'sagt', (x) => x.dunkel); e.an = e.sichtbar[0] }],
  [7, 'Behauptung im Dunkeln', hat('sagt', (e) => e.dunkel), (p) => { erstes(p, 'sagt', (e) => e.dunkel).behauptet = 'Fenster' }],
  [7, 'Sprecher versteckt in einem Feld', hat('sagt', (e) => e.dunkel), (p) => { const e = erstes(p, 'sagt', (x) => x.dunkel); e.dunkel = { wer: e.sichtbar[0] } }],
  [7, 'Licht zu frueh', hat('sagt', (e) => e.dunkel), (p) => { const [licht] = p.ereignisse.splice(erstes(p, 'licht').nr, 1); einfuegen(p, erstes(p, 'stromausfall').nr + 1, licht) }],
  [7, 'kein Licht', hat('licht'), (p) => { p.ereignisse.splice(erstes(p, 'licht').nr, 1); p.ereignisse.forEach((x, k) => { x.nr = k }) }],
  [7, 'zweimal Licht', hat('licht'), (p) => { const e = erstes(p, 'licht'); einfuegen(p, e.nr, e) }],
  [8, 'Luecke in den Nummern', () => true, (p) => { p.ereignisse.splice(3, 1) }],
  [8, 'nach dem Ende kommt noch etwas', () => true, (p) => { p.ereignisse.push({ ...erstes(p, 'start'), nr: p.ereignisse.length }) }],
  [8, 'die Wahrheit fehlt', () => true, (p) => { p.ereignisse.pop() }],
]

test('Gegenproben: jede verfaelschte Partie wird unter der richtigen Eigenschaft gemeldet', async () => {
  for (const [nr, was, passt, verfaelsche] of GEGENPROBEN) {
    const p = await partieMit(passt)
    assert.deepEqual(pruefePartie(p), [], `${was}: vorher sauber`)
    verfaelsche(p)
    const funde = pruefePartie(p)
    assert.ok(funde.some((f) => f.nr === nr), `Eigenschaft ${nr} (${was}) schlaegt nicht an, gemeldet: ${JSON.stringify(funde.slice(0, 3))}`)
  }
  assert.deepEqual([...new Set(GEGENPROBEN.map(([nr]) => nr))].sort(), Object.keys(EIGENSCHAFTEN).map(Number), 'jede Eigenschaft hat eine Gegenprobe')
})

test('Lauf: ein Fund nennt Startwert, Figurenzahl, Regeln und Eigenschaft; ein Absturz zaehlt auch', async () => {
  const { funde } = await chaosLauf(3, 40, { pruefer: () => [{ nr: 4, text: 'erfunden' }] })
  assert.equal(funde.length, 3)
  const { namen, regeln } = aufstellung(41)
  const zeile = fundZeile(funde[1])
  assert.match(zeile, new RegExp(`^Startwert 41, ${namen.length} Figuren`))
  assert.ok(zeile.includes(EIGENSCHAFTEN[4]) && zeile.endsWith('npm run chaos -- 1 41'))
  for (const k of Object.keys(funde[1].regeln)) assert.deepEqual(funde[1].regeln[k], regeln[k])
  const absturz = await chaosLauf(1, 1, { pruefer: () => { throw new Error('kaputt') } })
  assert.match(fundZeile(absturz.funde[0]), /Absturz.*kaputt/)
})

test('Kommandozeile: Lauf mit Zusammenfassung, falsche Zahlen werden abgelehnt', () => {
  const datei = fileURLToPath(new URL('../tools/chaos.mjs', import.meta.url))
  const ruf = (...a) => spawnSync(process.execPath, [datei, ...a], { encoding: 'utf8' })
  const gut = ruf('20', '5')
  assert.equal(gut.status, 0, gut.stderr)
  assert.match(gut.stdout, /20 Chaos-Partien \(Startwert 5\)[\s\S]*Keine Spielregel verletzt/)
  for (const a of [['0'], ['viele'], ['10', '-1'], ['10', '1.5'], ['1', '2', '3']]) assert.equal(ruf(...a).status, 2, a.join(' '))
})
