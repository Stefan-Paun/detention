// Kurz-Tutorial und Uebungspartie (Issue #15): fester Startwert, Hinweise je Ereignisart, nichts Privates.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { zufall } from '../spiel/zufall.mjs'
import * as P from '../spiel/partie.mjs'
import { spieleBisZumEnde } from '../spiel/schleife.mjs'
import { skriptGehirn } from '../spiel/skriptgehirne.mjs'
import { KI_FIGUREN } from '../spiel/name.mjs'
import { ORT_NAMEN } from '../spiel/welt.mjs'
import { UEBUNG_STARTWERT, HINWEISE, hinweisSchluessel, warteSchluessel, tutorial } from '../spiel/tutorial.mjs'

// Ein Mensch, der den gemeinsamen Zufall nicht anfasst (wie das Browser-Gehirn): fester Platz, sonst still
const mensch = (platz, text) => ({
  abend: () => ({ text }), diskussion: () => ({ art: 'schweigt' }), nacht: () => ({ platz }),
  untersuchen: () => null, zeigen: () => false, abstimmung: () => ({ fuer: null }),
})

// Uebungspartie wie im Server bis zum Morgen nach Nacht 1
async function uebungBisMorgen(platz, name = 'Alex', text = 'Hallo.') {
  const namen = [...KI_FIGUREN, name]
  const z = zufall(UEBUNG_STARTWERT)
  const p = P.neuePartie(namen, z, { spieler: name })
  const mitPetze = !!P.petze(p)
  const gehirne = Object.fromEntries(namen.map((n) => [n, n === name ? mensch(platz, text) : skriptGehirn(n, p.rollen[n], z, { mitPetze })]))
  await spieleBisZumEnde(p, gehirne, { zufall: z, abbruch: () => p.nacht > 1 }).catch((f) => { if (!/abgebrochen/.test(f.message)) throw f })
  return p
}

test('Uebung: fester Startwert macht dich zum Schueler, Nacht 1 hat Spur mit Richtung, Staub und Zeugen', async () => {
  for (const platz of ORT_NAMEN) {
    for (const [name, text] of [['Alex', 'Hallo.'], ['Kim', 'Ich stand an der Tafel, ehrlich.']]) {
      const p = await uebungBisMorgen(platz, name, text)
      const was = `${name} ${platz}`
      assert.equal(p.rollen[name], 'schueler', was)
      const n1 = p.ereignisse.filter((e) => e.nacht === 1)
      const spur = n1.find((e) => e.art === 'fund' && e.typ === 'spur')
      assert.ok(spur && !spur.verwischt && ['tuer', 'fenster'].includes(spur.richtung), `${was}: gut sichtbare Spur`)
      assert.ok(n1.some((e) => e.art === 'fund' && e.typ === 'staub'), `${was}: Kreidestaub`)
      assert.ok(n1.filter((e) => e.art === 'beobachtung' && e.typ === 'gesehen').length >= 2, `${was}: Zeugen`)
      assert.ok(n1.some((e) => e.art === 'beobachtung' && e.wer === name && /^gesehen/.test(e.typ) && (e.name || e.namen?.length)), `${was}: du siehst jemanden`)
      assert.ok(!p.verschwunden.includes(name), `${was}: Nacht-1-Schutz`)
    }
  }
})

test('Tutorial: zu jedem Ereignistyp am Anfang hoechstens ein Hinweis, Privates anderer bekommt keinen', async () => {
  const p = await uebungBisMorgen('Pulte')
  const ich = 'Alex'
  const tour = tutorial()
  const proArt = {}
  for (const e of P.verlaufFuer(p, ich)) {
    if (tour.naechster(hinweisSchluessel(e, ich))) proArt[e.art] = (proArt[e.art] || 0) + 1
  }
  for (const [art, n] of Object.entries(proArt)) assert.ok(n <= (art === 'fund' ? 3 : 1), `${art}: ${n} Hinweise`)
  for (const art of ['start', 'rolle', 'nacht', 'beobachtung', 'verschwunden', 'diskussion']) assert.equal(proArt[art], 1, art)
  // Ein zweiter Durchlauf mit demselben Zustand bringt nichts Neues
  for (const e of P.verlaufFuer(p, ich)) assert.equal(tour.naechster(hinweisSchluessel(e, ich)), null)
  // Zuschauer/Geist sehen fremde Rollen und Beobachtungen: dazu kein Hinweis
  const fremd = p.ereignisse.filter((e) => (e.art === 'rolle' && e.name !== ich) || (e.art === 'beobachtung' && e.wer !== ich))
  assert.ok(fremd.length > 0)
  for (const e of fremd) assert.equal(hinweisSchluessel(e, ich), null)
  assert.equal(hinweisSchluessel({ art: 'rolle', name: ich }, null), null)
})

test('Tutorial: Hinweise nennen keine Figuren und keine Rollen anderer, Eingaben haben eigene Hinweise', () => {
  for (const [k, t] of Object.entries(HINWEISE)) {
    assert.equal(typeof t, 'string'); assert.ok(t.length > 20 && t.length < 260, k)
    for (const n of KI_FIGUREN) assert.ok(!new RegExp(`\\b${n}\\b`).test(t), `${k} nennt ${n}`)
    assert.ok(!/(ist|war) (der Schatten|die Petze|der Schlüsselträger)/.test(t), `${k} verrät eine Rolle`)
  }
  assert.equal(warteSchluessel({ art: 'sagen', pflicht: true }), 'warte:sagen-pflicht')
  assert.equal(warteSchluessel({ art: 'sagen', pflicht: false }), 'warte:sagen')
  assert.equal(warteSchluessel({ art: 'sagen', pflicht: false, dunkel: true }), null, 'im Stromausfall gibt es kein „zu …“')
  assert.equal(hinweisSchluessel({ art: 'stromausfall' }), 'stromausfall')
  for (const art of ['nacht', 'untersuchen', 'zeigen', 'stimme']) assert.equal(warteSchluessel({ art }), `warte:${art}`)
  assert.equal(warteSchluessel(null), null); assert.equal(warteSchluessel({ art: 'quatsch' }), null)
  assert.equal(hinweisSchluessel({ art: 'fund', typ: 'unbekannt' }), null)
  assert.equal(hinweisSchluessel(null), null)
})

test('Tutorial: Zustand je Hinweis einmal, Unsinn aus dem Speicher wird ignoriert', () => {
  const t = tutorial(['nacht', 42, 'gibtsnicht', null])
  assert.deepEqual(t.gesehen(), ['nacht'])
  assert.equal(t.naechster('nacht'), null)
  assert.equal(t.naechster('start'), HINWEISE.start)
  assert.equal(t.naechster('start'), null)
  assert.equal(t.naechster('gibtsnicht'), null)
  assert.equal(t.naechster(null), null)
  assert.deepEqual(t.gesehen().sort(), ['nacht', 'start'])
  assert.deepEqual(tutorial('kaputt').gesehen(), [])
  assert.deepEqual(tutorial(['toString', '__proto__']).gesehen(), [])
  assert.equal(t.naechster('constructor'), null)
  assert.equal(hinweisSchluessel({ art: 'toString' }), null); assert.equal(warteSchluessel({ art: 'constructor' }), null)
})
