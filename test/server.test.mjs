import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { erstelleServer, pruefePort, pruefeName } from '../server.mjs'
import { hinweisFuer, tafelZeile, verbindungsFehler } from '../tools/zughinweis.mjs'
import { hefteSpeicher } from '../spiel/hefte.mjs'
import { skriptGehirn } from '../tools/skriptgehirne.mjs'
import { browserGehirn } from '../spiel/browsergehirn.mjs'
import { zufall } from '../spiel/zufall.mjs'
import { SCHATTEN, SCHLUESSEL } from '../spiel/rollen.mjs'

const fabrik = (name, rolle, { zufall: z }) => skriptGehirn(name, rolle, z)

// Liest SSE-Ereignisse, bis `bis(ereignisse)` wahr ist oder die Zeit um ist.
async function sse(port, bis, { auf = async () => {}, zeit = 8000, kopf = {} } = {}) {
  const ac = new AbortController()
  const wecker = setTimeout(() => ac.abort(), zeit)
  const r = await fetch(`http://127.0.0.1:${port}/ereignisse`, { signal: ac.signal, headers: kopf })
  const leser = r.body.getReader(); const dec = new TextDecoder()
  const ereignisse = []; let rest = ''
  const ende = Date.now() + zeit
  try {
    while (Date.now() < ende) {
      const { value, done } = await leser.read(); if (done) break
      rest += dec.decode(value, { stream: true })
      let i
      while ((i = rest.indexOf('\n\n')) >= 0) {
        const block = rest.slice(0, i); rest = rest.slice(i + 2)
        const art = /^event: (.+)$/m.exec(block)?.[1], data = /^data: (.*)$/m.exec(block)?.[1]
        const e = { art, daten: JSON.parse(data), id: /^id: (.+)$/m.exec(block)?.[1] ?? null }
        ereignisse.push(e); await auf(e)
      }
      if (bis(ereignisse)) break
    }
  } catch (f) { if (f.name !== 'AbortError') throw f } finally { clearTimeout(wecker); ac.abort() }
  return ereignisse
}
const post = (port, pfad, body) => fetch(`http://127.0.0.1:${port}${pfad}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }))

test('Server: statische Seite, nur lokaler Host, kein Pfad-Ausbruch', async () => {
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0 })
  const port = await s.starten()
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`); assert.equal(r.status, 200); assert.match(await r.text(), /Nachsitzen/)
    assert.equal((await fetch(`http://127.0.0.1:${port}/app.js`)).status, 200)
    assert.equal((await fetch(`http://127.0.0.1:${port}/../package.json`)).status, 404)
    const fremd = await new Promise((f) => http.get({ host: '127.0.0.1', port, path: '/', headers: { host: 'boese.example' } }, (r) => f(r.statusCode)))
    assert.equal(fremd, 403)   // fetch() erlaubt keinen eigenen Host-Header, darum roh
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/status`)).text(), 'null')
  } finally { await s.schliessen() }
})

test('Server: Zuschauer-Partie laeuft mit Skript-Gehirnen bis zum Ende, Rollen sichtbar', async () => {
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0, startwert: 5 })
  const port = await s.starten()
  try {
    const { status, body } = await post(port, '/partie', { zuschauen: true })
    assert.equal(status, 200); assert.equal(body.zuschauen, true); assert.ok(body.rollen)
    const ev = await sse(port, (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende'))
    const arten = ev.filter((e) => e.art === 'ereignis').map((e) => e.daten.art)
    assert.ok(arten.includes('schatten-waehlt') && arten.includes('pruefung') && arten.includes('platz') && arten.includes('fund'), 'Zuschauer sehen auch die Nacht und die Funde')
    assert.ok(ev.some((e) => e.art === 'tippt'))
    assert.ok(!ev.some((e) => e.art === 'ereignis' && 'sichtbar' in e.daten), 'Sichtbarkeitsliste geht nicht an den Browser')
    assert.ok(['schueler', 'schatten'].includes(s.partie().sieger))
  } finally { await s.schliessen() }
})

test('Server: Spieler-Partie, Eingaben per POST, private Ereignisse bleiben privat', async () => {
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0, startwert: 7 })
  const port = await s.starten()
  try {
    const { body } = await post(port, '/partie', { name: 'Stefan' })
    assert.equal(body.spieler, 'Stefan'); assert.equal(body.rollen, null)
    const rolle = body.rolle
    const ev = await sse(port, (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende'), {
      auf: async (e) => {
        // Die erste Eingabe kann schon vor dem Verbinden gefragt worden sein: dann steht sie im Status
        const w = e.art === 'warte' ? e.daten : e.art === 'status' ? e.daten?.warte : null
        if (!w) return
        if (w.art === 'sagen') await post(port, '/aktion', { art: 'sagt', text: 'Ich war am Fenster.', an: w.andere[0] })
        else if (w.art === 'stimme') await post(port, '/aktion', { fuer: w.optionen[0] })
        else if (w.art === 'nacht') await post(port, '/aktion', { platz: w.orte[0], ziel: w.optionen[0] })
        else if (w.art === 'untersuchen') await post(port, '/aktion', { ort: w.orte[0] })
        else if (w.art === 'zeigen') await post(port, '/aktion', { zeigen: true })
      }, zeit: 15000,
    })
    const p = s.partie()
    assert.equal(p.phase, 'ende')
    const alles = ev.filter((e) => e.art === 'ereignis').map((e) => e.daten)
    // Sobald Stefan raus ist, sieht er als Geist alles; privat bleibt nur, was davor kam
    const raus = alles.findIndex((e) => (e.art === 'verschwunden' || e.art === 'eingesperrt') && e.name === 'Stefan')
    const gesehen = raus < 0 ? alles : alles.slice(0, raus)
    if (raus >= 0) assert.ok(alles.slice(raus).some((e) => e.art === 'platz' && e.wer !== 'Stefan') || p.nacht === alles[raus].nacht, 'als Geist sieht er die Plaetze der anderen')
    assert.ok(alles.filter((e) => e.art === 'rolle').every((e) => e.name === 'Stefan'), 'nur die eigene Rolle')
    if (rolle !== SCHATTEN) assert.ok(!gesehen.some((e) => e.art === 'schatten-waehlt'))
    if (rolle !== SCHLUESSEL) assert.ok(!gesehen.some((e) => e.art === 'pruefung'))
    assert.ok(gesehen.filter((e) => e.art === 'platz').every((e) => e.wer === 'Stefan'), 'nur der eigene Platz')
    assert.ok(gesehen.filter((e) => e.art === 'ergebnis').every((e) => e.wer === 'Stefan'), 'nur eigene Untersuchungsergebnisse')
    assert.ok(gesehen.some((e) => e.art === 'sagt' && e.von === 'Stefan' && e.text === 'Ich war am Fenster.'))
    const falsch = await post(port, '/aktion', { art: 'sagt', text: 'zu spaet' })
    assert.equal(falsch.status, 400)
  } finally { await s.schliessen() }
})

test('Browser-Gehirn weist ungueltige Eingaben ab und loest gueltige ein', async () => {
  const gesendet = []
  const g = browserGehirn('Stefan', SCHATTEN, { sende: (a, d) => gesendet.push([a, d]) })
  assert.equal(g.aktion({ art: 'sagt', text: 'x' }), 'Gerade ist keine Eingabe gefragt')
  const v = g.abend([], ['Stefan', 'Mira', 'Lea'])
  assert.deepEqual(g.wartetAuf(), { art: 'sagen', pflicht: true, andere: ['Mira', 'Lea'] })
  assert.equal(g.aktion({ art: 'schweigt' }), 'Sag zumindest einen Satz')
  assert.match(g.aktion({ art: 'sagt', text: '  Hallo  ', an: 'Niemand' }), /Niemand ist nicht im Raum/)
  assert.equal(g.aktion({ art: 'sagt', text: '  Hallo  ', an: null }), null)
  assert.deepEqual(await v, { art: 'sagt', text: 'Hallo', an: null, behauptet: null })
  const n = g.nacht([], ['Stefan', 'Mira', 'Lea'], { orte: ['Tür', 'Fenster'], ziele: ['Lea'] })
  assert.deepEqual(g.wartetAuf(), { art: 'nacht', aufgabe: 'holen', orte: ['Tür', 'Fenster'], optionen: ['Lea'], verwischen: false })
  assert.match(g.aktion({ ziel: 'Lea' }), /Du brauchst einen Platz\. Plätze: Tür, Fenster/)
  assert.match(g.aktion({ platz: 'Mond', ziel: 'Lea' }), /„Mond“ ist kein Platz/)
  assert.match(g.aktion({ platz: 'Tür', ziel: 'Mira' }), /Mira kannst du heute nicht holen\. Möglich: Lea/)
  assert.match(g.aktion({ platz: 'Tür' }), /wen du holst/)
  assert.equal(g.aktion({ platz: 'Tür', ziel: 'Lea' }), null)
  assert.deepEqual(await n, { platz: 'Tür', ziel: 'Lea', verwischen: false })
  const u = g.untersuchen([], [], { orte: ['Tür', 'Klassenbuch'] })
  assert.match(g.aktion({ ort: 'Keller' }), /„Keller“ kannst du nicht untersuchen\. Möglich: Tür, Klassenbuch oder nichts/)
  assert.equal(g.aktion({ ort: null }), null)
  assert.equal(await u, null)
  const z = g.zeigen([], [], { ergebnis: { text: 'Hier stand Mira.' } })
  assert.deepEqual(g.wartetAuf(), { art: 'zeigen', ergebnis: 'Hier stand Mira.' })
  assert.equal(g.aktion({ zeigen: true }), null); assert.equal(await z, true)
  const d2 = g.diskussion([], ['Stefan', 'Mira'])
  assert.match(g.aktion({ art: 'sagt', text: 'Hi', an: 'Hans' }), /Hans ist nicht im Raum/)
  assert.equal(g.aktion({ art: 'sagt', text: 'Hi', an: 'Mira' }), null); assert.equal((await d2).an, 'Mira')
  const st = g.abstimmung([], ['Stefan', 'Mira'])
  assert.match(g.aktion({ fuer: 'Stefan' }), /steht nicht zur Wahl/)
  assert.equal(g.aktion({ fuer: null }), null)
  assert.deepEqual(await st, { fuer: null })
  const d = g.diskussion([], ['Stefan', 'Mira'])
  g.abbrechen()
  await assert.rejects(d, /abgebrochen/)
  assert.ok(gesendet.some(([a, d]) => a === 'warte' && d === null))
})

test('Server: nach dem Ende schreiben Figuren mit heftSchreiben ins Heft, /hefte nur zwischen Partien', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-srv-hefte-'))
  const hefte = hefteSpeicher({ ordner })
  const gelesen = {}
  const fabrikMitHeft = (name, rolle, opts) => {
    gelesen[name] = opts.heft
    const g = skriptGehirn(name, rolle, opts.zufall)
    g.heftSchreiben = async (sicht, z) => ({ eintrag: `${name}: der Schatten war ${z.schatten}.`, vertrauen: { Sam: -1 } })
    return g
  }
  hefte.schreiben('Mira', { eintrag: 'Alter Eintrag.', vertrauen: { Lea: 2 } })
  const s = erstelleServer({ gehirnFabrik: fabrikMitHeft, hefte, port: 0, pause: 0, startwert: 5 })
  const port = await s.starten()
  try {
    await post(port, '/partie', { zuschauen: true })
    assert.match(gelesen.Mira, /Alter Eintrag/); assert.equal(gelesen.Lea, '')
    assert.equal((await fetch(`http://127.0.0.1:${port}/hefte`)).status, 403, 'waehrend der Partie gesperrt')
    const ev = await sse(port, (l) => l.some((e) => e.art === 'hefte'))
    const h = ev.find((e) => e.art === 'hefte').daten
    assert.ok(Object.keys(h).length >= 5); assert.match(h.Nora.eintrag, /der Schatten war/)
    assert.equal(hefte.lesen('Mira').length, 2); assert.equal(hefte.lesen('Mira').at(-1).sieger, s.partie().sieger)
    const r = await fetch(`http://127.0.0.1:${port}/hefte`); assert.equal(r.status, 200)
    const alle = await r.json(); assert.equal(alle.Mira.length, 2)
    assert.ok(ev.some((e) => e.art === 'status' && e.daten?.hefteGeschrieben === true))
  } finally { await s.schliessen() }
})

test('Startfehler: belegter Port gibt eine deutsche Meldung statt Absturz', async () => {
  const a = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0 })
  const port = await a.starten()
  const b = erstelleServer({ gehirnFabrik: fabrik, port, pause: 0 })
  await assert.rejects(b.starten(), /Port \d+ ist belegt – starte mit NACHSITZEN_PORT=\d+ npm start/)
  await a.schliessen()
})

test('Startfehler: ungültiger NACHSITZEN_PORT wird abgelehnt', () => {
  assert.equal(pruefePort(undefined), 4800)
  assert.equal(pruefePort(''), 4800)
  assert.equal(pruefePort(' '), 4800)
  assert.equal(pruefePort('4801'), 4801)
  assert.equal(pruefePort('0'), 0)
  for (const schlecht of ['abc', '-1', '65536', '12.5']) assert.throws(() => pruefePort(schlecht), /Ungültiger Port/)
})

test('Spielername: Prüfung und reservierte Wörter', async () => {
  assert.equal(pruefeName('  Stefan  '), 'Stefan')
  assert.equal(pruefeName(''), 'Du')
  assert.equal(pruefeName(undefined), 'Du')
  for (const schlecht of ['niemand', 'ALLE', 'du', 'Klassenbuch', 'Ben', 'Tür', 'Pulte', 'x'.repeat(21), 'a<b', 'a\u0007b']) assert.throws(() => pruefeName(schlecht), undefined, schlecht)
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0 })
  const port = await s.starten()
  const r = await post(port, '/partie', { name: 'niemand' })
  assert.equal(r.status, 400)
  assert.match(r.body.fehler, /schon belegt/)
  // Ein abgelehnter Name lässt eine laufende Partie weiterlaufen
  assert.equal((await post(port, '/partie', { name: 'Stefan' })).status, 200)
  assert.equal((await post(port, '/partie', { name: 'Tür' })).status, 400)
  assert.notEqual(s.partie().phase, 'ende')
  await s.schliessen()
})

test('zug.mjs: Hinweis für jede warte-Art und Verbindungsfehler', () => {
  const faelle = [
    [{ art: 'sagen', andere: ['Mira', 'Jonas'], pflicht: true }, /DU BIST DRAN: --sagen .*--an Mira\|Jonas.*Pflicht/],
    [{ art: 'sagen', andere: ['Mira'], pflicht: false }, /--schweigen/],
    [{ art: 'nacht', orte: ['Tür', 'Tafel'], aufgabe: 'verstecken', optionen: [] }, /NACHT: --platz Tür\|Tafel/],
    [{ art: 'nacht', orte: ['Tür'], aufgabe: 'holen', optionen: ['Mira'], verwischen: true }, /--ziel Mira.*--verwischen/],
    [{ art: 'untersuchen', orte: ['Tafel', 'Klassenbuch'], uebrig: 2 }, /noch 2×.*Tafel\|Klassenbuch\|nichts/],
    [{ art: 'zeigen', ergebnis: 'ein Ergebnis' }, /--zeigen ja\|nein/],
    [{ art: 'stimme', optionen: ['Mira'] }, /--stimme Mira\|niemand/],
    [null, /Die anderen sind dran/],
  ]
  for (const [w, muster] of faelle) assert.match(hinweisFuer(w), muster)
  assert.equal(tafelZeile({ art: 'sagen' }), '--- Übersicht: --tafel')
  assert.equal(tafelZeile({ art: 'nacht' }), null)
  assert.match(verbindungsFehler(4999, Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), /Kein Server auf Port 4999.*npm start -- --skript/)
})

test('Server: SSE traegt id: und liefert mit Last-Event-ID nur Neueres nach', async () => {
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0, startwert: 5 })
  const port = await s.starten()
  try {
    await post(port, '/partie', { zuschauen: true })
    const ende = (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende')
    await sse(port, ende)
    // Nach dem Ende kommt der Status zweimal: vor und nach den Ereignissen. Erst beim zweiten ist alles da
    // (Node 20 liefert die Antwort in mehreren Stuecken, der erste Status allein reicht dann nicht).
    const komplett = (l) => l.filter((e) => e.art === 'status' && e.daten?.phase === 'ende').length >= 2
    // ohne Header kommt alles, jedes Ereignis mit id = nr
    const alle = (await sse(port, komplett)).filter((e) => e.art === 'ereignis')
    assert.ok(alle.length > 10)
    assert.ok(alle.every((e) => e.id === `1-${e.daten.nr}`))
    assert.equal(alle[0].daten.nr, 0)
    // mit Last-Event-ID: 5 nur ab nr 6
    const rest = (await sse(port, komplett, { kopf: { 'last-event-id': '1-5' } })).filter((e) => e.art === 'ereignis')
    assert.equal(rest[0].daten.nr, 6)
    assert.equal(rest.length, alle.filter((e) => e.daten.nr > 5).length)
    // blanke Zahl gilt fuer die laufende Partie
    const blank = (await sse(port, komplett, { kopf: { 'last-event-id': '5' } })).filter((e) => e.art === 'ereignis')
    assert.equal(blank[0].daten.nr, 6)
    // eine Nummer, die es noch nicht gibt, oder eine fremde Partie liefert alles
    const fremd = (await sse(port, komplett, { kopf: { 'last-event-id': '1-99999' } })).filter((e) => e.art === 'ereignis')
    assert.equal(fremd.length, alle.length)
    const andere = (await sse(port, komplett, { kopf: { 'last-event-id': '7-5' } })).filter((e) => e.art === 'ereignis')
    assert.equal(andere.length, alle.length)
    // Unsinn im Header wird wie "kein Header" behandelt
    const unsinn = (await sse(port, komplett, { kopf: { 'last-event-id': 'abc' } })).filter((e) => e.art === 'ereignis')
    assert.equal(unsinn.length, alle.length)
  } finally { await s.schliessen() }
})

test('Server: neue Partie beendet die laufende Zuschauer-Partie (keine Gehirn-Aufrufe, keine alten Ereignisse)', async () => {
  let aktuell = 1
  const aufrufe = { 1: 0, 2: 0 }
  const zaehlend = (name, rolle, { zufall: z }) => {
    const nr = aktuell
    const g = skriptGehirn(name, rolle, z)
    const w = (fn) => (...a) => { aufrufe[nr]++; return fn.apply(g, a) }
    return { ...g, abend: w(g.abend), nacht: w(g.nacht), diskussion: w(g.diskussion), abstimmung: w(g.abstimmung) }
  }
  const s = erstelleServer({ gehirnFabrik: zaehlend, port: 0, pause: 30, startwert: 5 })
  const port = await s.starten()
  try {
    await post(port, '/partie', { zuschauen: true })
    const alt = s.partie()
    await new Promise((f) => setTimeout(f, 250))
    assert.ok(aufrufe[1] > 0 && alt.phase !== 'ende', 'alte Partie laeuft noch')
    aktuell = 2
    await post(port, '/partie', { name: 'Test' })
    const [ereignisse, anzahl] = [alt.ereignisse.length, aufrufe[1]]
    const ev = await sse(port, () => false, { zeit: 500 })
    assert.equal(alt.ereignisse.length, ereignisse, 'alte Partie erzeugt keine Ereignisse mehr')
    assert.equal(aufrufe[1], anzahl, 'alte Gehirne werden nicht mehr gefragt')
    const neu = s.partie()
    assert.notEqual(neu, alt)
    // Im Strom stehen nur Ereignisse der neuen Partie (Mensch Test, keine Zuschauer-Rollenliste)
    assert.ok(ev.filter((e) => e.art === 'status' && e.daten).every((e) => e.daten.spieler === 'Test' && !e.daten.zuschauen))
  } finally { await s.schliessen() }
})

test('Server: eine abgelehnte neue Partie (doppelter Name) laesst die laufende Partie weiterlaufen', async () => {
  const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 20, startwert: 5 })
  const port = await s.starten()
  try {
    await post(port, '/partie', { zuschauen: true })
    const alt = s.partie()
    const r = await post(port, '/partie', { name: 'Mira' })
    assert.equal(r.status, 400)
    assert.equal(s.partie(), alt)
    const ev = await sse(port, (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende'))
    assert.equal(alt.phase, 'ende', 'alte Partie wurde nicht abgewuergt')
    assert.ok(ev.length > 0)
  } finally { await s.schliessen() }
})

test('Server: Stromausfall verraet den Sprecher weder per tippt noch per Ereignis', async () => {
  // Startwert 1: Stromausfall in einer Spieler-Partie, waehrend Stefan noch im Raum ist (prueft die erste Zusicherung)
  for (const startwert of [1]) {
    const s = erstelleServer({ gehirnFabrik: fabrik, port: 0, pause: 0, startwert })
    const port = await s.starten()
    try {
      await post(port, '/partie', { name: 'Stefan' })
      const ev = await sse(port, (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende'), {
        auf: async (e) => {
          const w = e.art === 'warte' ? e.daten : e.art === 'status' ? e.daten?.warte : null
          if (!w) return
          if (w.art === 'sagen') await post(port, '/aktion', { art: 'sagt', text: 'Ich war am Fenster.', an: w.andere[0] })
          else if (w.art === 'stimme') await post(port, '/aktion', { fuer: null })
          else if (w.art === 'nacht') await post(port, '/aktion', { platz: w.orte[0], ziel: w.optionen[0] })
          else if (w.art === 'untersuchen') await post(port, '/aktion', { ort: null })
          else if (w.art === 'zeigen') await post(port, '/aktion', { zeigen: false })
        }, zeit: 15000,
      })
      const p = s.partie()
      const strom = p.ereignisse.find((e) => e.art === 'stromausfall')
      assert.ok(strom, 'Startwert liefert keinen Stromausfall')   // dass Stefan im Raum war, zeigt sein eigenes im-dunkeln unten
      const i = ev.findIndex((e) => e.art === 'ereignis' && e.daten.art === 'stromausfall')
      const j = ev.findIndex((e, k) => k > i && e.art === 'ereignis' && e.daten.art === 'licht')
      assert.ok(i >= 0 && j > i)
      const fenster = ev.slice(i, j)
      assert.ok(!fenster.some((e) => e.art === 'tippt'), 'im Dunkeln kein "X überlegt"')
      const dunkel = fenster.filter((e) => e.art === 'ereignis' && e.daten.art === 'sagt')
      assert.ok(dunkel.length > 0)
      assert.ok(dunkel.every((e) => e.daten.von === 'Eine Stimme im Dunkeln' && e.daten.an === null))
      assert.ok(fenster.filter((e) => e.art === 'ereignis' && e.daten.art === 'im-dunkeln').every((e) => e.daten.wer === 'Stefan'), 'fremde Sprecher bleiben geheim')
      assert.ok(fenster.some((e) => e.art === 'ereignis' && e.daten.art === 'im-dunkeln' && e.daten.wer === 'Stefan'), 'Stefan erfaehrt, dass er es war')
    } finally { await s.schliessen() }
  }
})

test('Server: /protokoll erst nach dem Ende, ohne Hefte und ohne Schluessel', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-srv-protokoll-'))
  const hefte = hefteSpeicher({ ordner })
  const MARKER = ['GEHEIM', 'HEFT'].join('-')
  hefte.schreiben('Mira', { eintrag: `${MARKER}: Stefan wirkt nervös.`, vertrauen: { Stefan: -2 } })
  const fabrikMitHeft = (name, rolle, opts) => {
    const g = skriptGehirn(name, rolle, opts.zufall)
    g.heftSchreiben = async () => ({ eintrag: `${MARKER} neu`, vertrauen: {} })
    return g
  }
  const schluessel = ['sk', 'ant', 'test', 'nie', 'im', 'protokoll'].join('-')   // nur zur Laufzeit zusammengesetzt
  const alt = process.env.ANTHROPIC_API_KEY
  process.env.ANTHROPIC_API_KEY = schluessel
  const s = erstelleServer({ gehirnFabrik: fabrikMitHeft, hefte, port: 0, pause: 0, startwert: 9 })
  const port = await s.starten()
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/protokoll`)).status, 409, 'ohne Partie')
    await post(port, '/partie', { name: 'Stefan' })
    const vorher = await fetch(`http://127.0.0.1:${port}/protokoll`)
    assert.equal(vorher.status, 409, 'waehrend der Partie (sie wartet auf Stefans ersten Satz)')
    assert.match((await vorher.json()).fehler, /erst nach der Partie/)
    await sse(port, (l) => l.some((e) => e.art === 'hefte'), {
      auf: async (e) => {
        const w = e.art === 'warte' ? e.daten : e.art === 'status' ? e.daten?.warte : null
        if (!w) return
        if (w.art === 'sagen') await post(port, '/aktion', { art: 'sagt', text: 'Ich war an der Tafel.' })
        else if (w.art === 'stimme') await post(port, '/aktion', { fuer: w.optionen[0] })
        else if (w.art === 'nacht') await post(port, '/aktion', { platz: w.orte[1], ziel: w.optionen[0] })
        else if (w.art === 'untersuchen') await post(port, '/aktion', { ort: w.orte[0] })
        else if (w.art === 'zeigen') await post(port, '/aktion', { zeigen: false })
      }, zeit: 15000,
    })
    assert.equal(s.partie().phase, 'ende')
    const r = await fetch(`http://127.0.0.1:${port}/protokoll`)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type'), /^text\/markdown/)
    assert.match(r.headers.get('content-disposition'), /attachment; filename="nachsitzen-protokoll\.md"/)
    const t = await r.text()
    assert.match(t, /Startwert: 9/)
    assert.match(t, /## Nacht 1/)
    assert.match(t, /Die Schüler haben gewonnen|Der Schatten hat gewonnen/)
    assert.match(t, /\*\*Stefan\*\*: Ich war an der Tafel\./)
    assert.ok(!t.includes(MARKER), 'nie ein Hefteintrag')
    assert.ok(!t.includes(schluessel) && !/sk-ant/.test(t), 'nie der Schluessel')
  } finally {
    await s.schliessen()
    if (alt === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = alt
  }
})

test('Server: Uebungspartie (Issue #15) laeuft mit Skript-Gehirnen bis zum Ende, ohne Fabrik und ohne Hefte', async () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'ns-srv-uebung-'))
  const hefte = hefteSpeicher({ ordner })
  let aufrufe = 0
  const gezaehlt = []
  const statistik = { anhaengen: (z) => { gezaehlt.push(z); return true }, lesen: () => gezaehlt }
  const teuer = (name, rolle, opts) => { aufrufe++; return fabrik(name, rolle, opts) }   // stuende fuer Claude
  const s = erstelleServer({ gehirnFabrik: teuer, hefte, statistik, port: 0, pause: 0, startwert: 7 })
  const port = await s.starten()
  try {
    const zuschauend = await post(port, '/partie', { name: 'Alex', zuschauen: true, uebung: true })
    assert.equal(zuschauend.status, 400)
    const { status, body } = await post(port, '/partie', { name: 'Alex', uebung: true, besetzung: ['Mira', 'Jonas', 'Lea'] })
    assert.equal(status, 200)
    assert.equal(body.uebung, true); assert.equal(body.hefte, false)
    assert.equal(body.rolle, 'schueler', 'fester Startwert der Uebung, nicht der des Servers')
    assert.equal(Object.keys(body.figuren).length, 7, 'Besetzung wird in der Uebung ignoriert')
    const ev = await sse(port, (l) => l.some((e) => e.art === 'status' && e.daten?.phase === 'ende'), {
      auf: async (e) => {
        const w = e.art === 'warte' ? e.daten : e.art === 'status' ? e.daten?.warte : null
        if (!w) return
        if (w.art === 'sagen') await post(port, '/aktion', { art: 'sagt', text: 'Ich stand bei den Pulten.' })
        else if (w.art === 'stimme') await post(port, '/aktion', { fuer: w.optionen[0] })
        else if (w.art === 'nacht') await post(port, '/aktion', { platz: 'Pulte' })
        else if (w.art === 'untersuchen') await post(port, '/aktion', { ort: null })
        else if (w.art === 'zeigen') await post(port, '/aktion', { zeigen: false })
      }, zeit: 15000,
    })
    assert.equal(s.partie().phase, 'ende')
    assert.ok(ev.some((e) => e.art === 'tippt'), 'Skript-Figuren zeigen „überlegt“')
    assert.ok(ev.filter((e) => e.art === 'status' && e.daten).every((e) => e.daten.uebung === true && e.daten.hefte === false))
    await new Promise((f) => setTimeout(f, 50))
    assert.ok(!ev.some((e) => e.art === 'hefte'))
    assert.equal(aufrufe, 0, 'die Gehirnfabrik (Claude) wird nie gefragt')
    assert.deepEqual(fs.readdirSync(ordner), [], 'kein Heft geschrieben')
    assert.deepEqual(gezaehlt, [], 'die Uebung zaehlt nicht in der Statistik')
    // Danach eine normale Partie: wieder mit Fabrik und ohne Uebungs-Kennzeichen
    const normal = await post(port, '/partie', { zuschauen: true })
    assert.equal(normal.body.uebung, false); assert.ok(aufrufe > 0)
  } finally { await s.schliessen(); fs.rmSync(ordner, { recursive: true, force: true }) }
})
