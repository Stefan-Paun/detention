// Nachsitzen im Browser: Verlauf aus Sicht des Spielers, Spurentafel (Raumplan, Wissen, Funde),
// Pixel-Avatare und Eingaben an den Server. Alles Deutsch, keine Abhaengigkeiten.

import { layout, zeichneFigur, klasseAnimator, waehleSchreck, beschreibeSzene } from './klasse.js'
import { tonAnlage } from './ton.js'
import { starteEditor, besetzung } from './editor.js'
import { farbeFuer } from './besetzung.js'
import { soLiefEs } from '../spiel/statistik.mjs'
import { tutorial, hinweisSchluessel, warteSchluessel } from '../spiel/tutorial.mjs'
import { lanGast, lanGastgeber, lanAnfrage, ereignisUrl } from './lan.js'

const $ = (id) => document.getElementById(id)
// Demo ohne Server: auf GitHub Pages (jeder Host ausser localhost) oder mit ?demo=1. Dann spielt
// public/lokal.js die Partie im Browser mit Skript-Figuren: kein fetch, kein EventSource, kein Schluessel.
// ?demo=0 erzwingt den echten Server (z. B. Aufruf ueber LAN-IP oder Tailscale).
// ?lan=1: Mitspielen im WLAN (server.mjs --lan), eigener Platz mit Token; nie Demo.
const DEMO_PARAM = new URLSearchParams(location.search).get('demo')
const LAN_GAST = new URLSearchParams(location.search).get('lan') === '1'
const DEMO = !LAN_GAST && (DEMO_PARAM === '1' || (DEMO_PARAM !== '0' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)))
let gast = null, gastgeber = null   // LAN-Modus: Oberflaeche aus public/lan.js
let leiter = null   // lokaler Spielleiter (nur Demo)
const ROLLE = { schatten: 'der Schatten', schluessel: 'der Schlüsselträger', petze: 'die Petze', schueler: 'ein normaler Schüler' }
const ROLLE_ERKLAERT = {
  schatten: 'Du holst nachts jemanden. Lüge über deinen Platz, lenke ab. Du gewinnst, wenn nur noch zwei übrig sind. Einmal kannst du die Spur verwischen.',
  schluessel: 'Du prüfst nachts eine Person und erfährst sicher, ob sie der Schatten ist. Teile es klug: zu früh, und der Schatten holt dich.',
  petze: 'Du erfährst jede zweite Nacht (Nacht 1, 3, …), welche Rolle eine Person deiner Wahl hat. Niemand sieht, wen du gewählt hast. Sag es weiter oder behalte es für dich: Man muss dir nicht glauben, und der Schatten holt dich, wenn du auffällst.',
  schueler: 'Finde den Schatten: Vergleiche, was die anderen über ihre Plätze sagen, mit Spuren, Beobachtungen und Beweisen.',
}
const PHASE = {
  abend: 'Abend. Die Tür ist zu.', nacht: 'Nacht. Die Lampe ist aus.', morgen: 'Morgen.',
  diskussion: 'Ihr redet.', abstimmung: 'Abstimmung: Wer kommt in den Keller?', ergebnis: 'Ergebnis.', ende: 'Ende.',
}
const GEIST_LAN = 'Du bist raus. Im WLAN-Spiel hörst du das Gespräch weiter, aber keine Geheimnisse der anderen. Bitte verrate den anderen nichts.'
const BEI = { 'Tür': 'bei der Tür', 'Tafel': 'an der Tafel', 'Pulte': 'bei den Pulten', 'Fenster': 'am Fenster' }
const ORT_TIPP = { 'Tür': 'ganz links · hört jeden Schritt im Raum', 'Tafel': 'links · merkt jeden, der vorbeihuscht', 'Pulte': 'Mitte · sieht je eine Person links und rechts', 'Fenster': 'ganz rechts · Mondlicht zeigt alle am Fenster' }
const RICHTUNG = { tuer: '← Richtung Tür', fenster: 'Richtung Fenster →', hier: '● gleich daneben' }
let status = null
let tippende = new Map()
let quelle = null
let karten = { privat: null, morgen: null }
let wissen = leeresWissen(0)
const szene = klasseAnimator($('szene'))
let sprecher = null, pulte = null
const ton = tonAnlage()
let schreckeBenutzt = []
let dunkel = false   // Stromausfall in der ersten Gespraechsrunde: Lampe aus
let gesehen = []        // alle gezeigten Ereignisse dieser Partie (fuer die Schluss-Karte „So lief es“)
let soKarte = null      // die Schluss-Karte, damit die Bilanz aus dem Status nachkommen kann

// --- Einstellungen: Ton, Schrecken, Daemmerung (nur fuer diesen Browser gemerkt) ------------
const einstellungen = { ton: false, schrecken: true, daemmerung: false, tipps: true }
try { Object.assign(einstellungen, JSON.parse(localStorage.getItem('nachsitzen.einstellungen') || '{}')) } catch {}
einstellungen.ton = false   // Ton braucht immer einen Klick (Browser-Regel)
function zeigeEinstellungen() {
  for (const k of ['ton', 'schrecken', 'daemmerung', 'tipps']) $(`r-${k}`).setAttribute('aria-pressed', String(einstellungen[k]))
  document.body.classList.toggle('daemmerung', einstellungen.daemmerung)
  try { localStorage.setItem('nachsitzen.einstellungen', JSON.stringify({ schrecken: einstellungen.schrecken, daemmerung: einstellungen.daemmerung, tipps: einstellungen.tipps })) } catch {}
}
$('r-ton').onclick = () => { einstellungen.ton = !einstellungen.ton; if (einstellungen.ton && !einstellungen.daemmerung) ton.einschalten(); else ton.ausschalten(); zeigeEinstellungen() }
$('r-schrecken').onclick = () => { einstellungen.schrecken = !einstellungen.schrecken; zeigeEinstellungen() }
$('r-tipps').onclick = () => { einstellungen.tipps = !einstellungen.tipps; zeigeEinstellungen() }
$('r-daemmerung').onclick = () => { einstellungen.daemmerung = !einstellungen.daemmerung; if (einstellungen.daemmerung) ton.ausschalten(); else if (einstellungen.ton) ton.einschalten(); zeigeEinstellungen(); zeigeSzene() }
zeigeEinstellungen()

// --- Tempo und Pause (nur beim Zuschauen; der Stand kommt vom Spielleiter im Status) ---------
function zeigeTempo() {
  const an = !!status?.zuschauen && status.phase !== 'ende' && !!status.tempo
  $('tempo').hidden = !an
  if (!an) return
  for (const b of document.querySelectorAll('#tempo [data-tempo]')) b.setAttribute('aria-pressed', String(b.dataset.tempo === status.tempo))
  $('r-pause').setAttribute('aria-pressed', String(!!status.pausiert))
  $('r-pause').textContent = status.pausiert ? 'Weiter' : 'Pause'
}
async function steuere(aktion) {
  if (DEMO) { const d = leiter?.aktion(aktion) ?? { ok: false, fehler: 'Keine laufende Partie' }; $('fehler').textContent = d.ok ? '' : d.fehler; return }
  try {
    const d = await (await fetch('/aktion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(aktion) })).json()
    $('fehler').textContent = d.ok ? '' : d.fehler
  } catch { $('fehler').textContent = 'Keine Verbindung zum Spiel' }
}
for (const b of document.querySelectorAll('#tempo [data-tempo]')) b.onclick = () => steuere({ art: 'tempo', wert: b.dataset.tempo })
$('r-pause').onclick = () => steuere({ art: 'pause', wert: !status?.pausiert })

// Ein Schreck pro Nacht, nur wenn gerade keine Eingabe offen ist (die Sekunde der Frage ist still)
function vielleichtErschrecken() {
  if (!einstellungen.schrecken || einstellungen.daemmerung) return
  const art = waehleSchreck(schreckeBenutzt)
  if (!art) return
  setTimeout(() => {
    if (status?.warte || status?.phase === 'ende' || einstellungen.daemmerung) return
    schreckeBenutzt.push(art); szene.erschrecke(art); ton.klang('schreck')
  }, 1500 + Math.random() * 3000)
}

// --- Tutorial: in der Uebungspartie je ein Tipp pro Ereignisart/Eingabe, einmal (spiel/tutorial.mjs) ---
// Welche Tipps schon kamen, merkt sich der Browser, damit ein Neuladen sie nicht wiederholt.
// Eine neue Uebung faengt wieder von vorn an.
const TUTORIAL_SPEICHER = 'nachsitzen.tutorialGesehen'
let uebungAktiv = false
let tour = tutorial(ladeGesehen())
function ladeGesehen() { try { return JSON.parse(localStorage.getItem(TUTORIAL_SPEICHER) || '[]') } catch { return [] } }
function tipp(schluessel) {
  if (!uebungAktiv || !einstellungen.tipps || (!status?.spieler && schluessel !== 'start')) return
  const text = tour.naechster(schluessel)
  if (!text) return
  regie(text, 'tipp')
  try { localStorage.setItem(TUTORIAL_SPEICHER, JSON.stringify(tour.gesehen())) } catch {}
}

function leeresWissen(nacht) { return { nacht, plaetze: {}, behauptet: {}, zettel: null, spur: null, staub: new Set(), durchgang: new Set(), zeilen: [], funde: [], opfer: null } }

// --- Pixel-Avatare: dieselbe Figur wie in der Szene, nur groesser ------------------------
function avatar(name, look, px = 4) {
  const c = document.createElement('canvas'); c.width = 12 * px; c.height = 14 * px
  c.setAttribute('role', 'img'); c.setAttribute('aria-label', name); c.title = name
  zeichneFigur(c.getContext('2d'), 0, 0, look, px)
  return c
}

// --- Verlauf -------------------------------------------------------------------------
const verlauf = $('verlauf')
function unten() { verlauf.scrollTop = verlauf.scrollHeight }
function regie(text, klasse = '') {
  const d = document.createElement('div'); d.className = `regie ${klasse}`; d.textContent = text
  verlauf.appendChild(d); unten()
}
function karte(art, titel) {
  const k = document.createElement('div'); k.className = `karte ${art}`
  const h = document.createElement('h4'); h.textContent = titel; k.appendChild(h)
  verlauf.appendChild(k); unten()
  return k
}
function kartenZeile(k, text, klasse = '') { const p = document.createElement('p'); p.className = klasse; p.textContent = text; k.appendChild(p); unten() }
function blase(von, text, { an = null, still = false } = {}) {
  const ich = von === status?.spieler
  const z = document.createElement('div'); z.className = `zeile${ich ? ' ich' : ''}`
  z.appendChild(avatar(von, status?.figuren?.[von], 4))
  const b = document.createElement('div'); b.className = `blase${still ? ' still' : ''}`
  if (!still) {
    const w = document.createElement('div'); w.className = 'wer'; w.style.color = farbe(von)
    w.textContent = ich ? 'Du' : von
    if (an) { const s = document.createElement('small'); s.textContent = `zu ${an === status?.spieler ? 'dir' : an}`; w.appendChild(s) }
    b.appendChild(w)
  }
  b.appendChild(document.createTextNode(text))
  z.appendChild(b); verlauf.appendChild(z); unten()
}
// Stromausfall: ein Satz ohne Namen und ohne Gesicht
function dunkleBlase(text) {
  const z = document.createElement('div'); z.className = 'zeile dunkel'
  const b = document.createElement('div'); b.className = 'blase'
  const w = document.createElement('div'); w.className = 'wer'; w.textContent = 'Eine Stimme im Dunkeln'
  b.appendChild(w); b.appendChild(document.createTextNode(text))
  z.appendChild(b); verlauf.appendChild(z); unten()
}
function farbe(name) {
  if (name === status?.spieler) return 'var(--ich)'
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--${name.toLowerCase()}`)
  return v.trim() ? `var(--${name.toLowerCase()})` : farbeFuer(name)   // eigene Figuren: stabile Farbe aus dem Namen
}

let hoechsteNr = -1   // hoechste gezeigte Ereignisnummer; Wiederholungen nach einer Wiederverbindung ignorieren
function zeigeEreignis(e) {
  if (typeof e.nr === 'number') {
    if (e.nr === 0 && hoechsteNr >= 0) { frisch(); zeigeTafel() }   // Startereignis einer neuen Partie (z. B. in anderem Tab gestartet)
    else if (e.nr <= hoechsteNr) return
    hoechsteNr = e.nr
  }
  const ich = status?.spieler
  gesehen.push(e)
  merke(e)
  switch (e.art) {
    case 'start': regie(e.text); break
    case 'rolle': if (e.name === ich) $('meinerolle').textContent = `Deine Rolle: ${ROLLE[e.rolle]}. ${ROLLE_ERKLAERT[e.rolle] || ''}`; break
    case 'nacht': dunkel = false; karten = { privat: null, morgen: null }; regie(`Nacht ${e.nacht}. ${e.text}`, 'dunkel'); ton.klang('nacht'); vielleichtErschrecken(); break
    case 'platz': regie(`${e.wer === ich ? 'Du stellst dich' : `${e.wer} stellt sich`} ${BEI[e.ort] || e.ort} hin.`, 'geheim'); break
    case 'schatten-waehlt': regie(e.wer && e.wer !== ich ? `${e.wer} ist der Schatten und schleicht zu ${e.ziel}.${e.verwischt ? ' Die Tinte wird mit dem Ärmel verwischt.' : ''}` : `Du schleichst zu ${e.ziel} und zurück.${e.verwischt ? ' Du verwischst die Tinte mit dem Ärmel.' : ''}`, 'geheim'); break
    case 'wahrheit': {
      const k = karte('morgen', 'Die Wahrheit')
      kartenZeile(k, Object.entries(e.rollen).map(([n, r]) => `${n === ich ? 'Du' : n}: ${ROLLE[r]}`).join(' · '), 'schwer')
      for (const d of e.imDunkeln || []) kartenZeile(k, `Im Dunkeln (Tag ${d.nacht}) sprach ${d.von === ich ? 'du' : d.von}: „${d.text}“`)
      for (const n of e.naechte) kartenZeile(k, `Nacht ${n.nacht}: ${Object.entries(n.plaetze).map(([k2, o]) => `${k2 === ich ? 'du' : k2} ${BEI[o] || o}`).join(', ')}. ${n.schatten} holt ${n.opfer}${n.verwischt ? ' und verwischt die Spur' : ''}.`)
      zeigeSoLiefEs()
      break
    }
    case 'petze-prueft': regie(`${e.wer && e.wer !== ich ? `${e.wer} erfährt` : 'Du erfährst'} von ${e.ziel}: ${ROLLE[e.rolle]}.`, 'geheim'); break
    case 'pruefung': regie(`${e.wer && e.wer !== ich ? `${e.wer} prüft` : 'Du prüfst'} ${e.ziel}: ${e.istSchatten ? 'DER SCHATTEN.' : 'kein Schatten.'}`, 'geheim'); break
    case 'beobachtung':
      if (e.wer !== ich && !status?.zuschauen && !status?.geist) break
      if (!karten.privat) karten.privat = karte('privat', `Nacht ${e.nacht} · was ${e.wer === ich ? 'du' : e.wer} mitbekommen ${e.wer === ich ? 'hast' : 'hat'}`)
      kartenZeile(karten.privat, (e.wer !== ich ? `${e.wer}: ` : '') + e.text); break
    case 'verschwunden':
      karten.morgen = karte('morgen', `Morgen ${e.nacht}`)
      kartenZeile(karten.morgen, e.text, 'schwer'); ton.klang('verschwunden')
      if (e.name === ich) regie(status?.lan ? GEIST_LAN : 'Du bist verschwunden. Als Geist siehst du ab jetzt alles: jeden Platz, jede Beobachtung, jeden Zettel. Die Spurentafel füllt sich von selbst.', 'ende'); break
    case 'fund': kartenZeile(karten.morgen || (karten.morgen = karte('morgen', `Morgen ${e.nacht}`)), e.text, e.typ === 'notiz' ? 'fund notiz' : 'fund'); break
    case 'zettel': kartenZeile(karten.morgen || (karten.morgen = karte('morgen', `Morgen ${e.nacht}`)), `Ein Zettel unter der Tür: „${e.text}“`, 'fund'); break
    case 'hausmeister': case 'glocke': case 'stromausfall': kartenZeile(karten.morgen || (karten.morgen = karte('morgen', `Morgen ${e.nacht}`)), e.text, 'ereignis'); if (e.art === 'stromausfall') dunkel = true; break
    case 'untersucht': blase(e.von, `${e.von === ich ? 'Du untersuchst' : 'untersucht'} ${e.ort === status?.klassenbuch ? 'das Klassenbuch' : `den Platz ${BEI[e.ort] || e.ort}`}.`, { still: true }); break
    case 'beweis': regie(`Beweis, vorgezeigt von ${e.von === ich ? 'dir' : e.von} (vom Spiel geprüft): ${e.text}`, 'beweis'); break
    case 'zettelwahl': regie(`Zettel aufgedeckt: ${Object.entries(e.stimmen).map(([v, f]) => `${v === ich ? 'du' : v} → ${f ?? 'niemand'}`).join(' · ')}`, 'schwer'); break
    case 'ergebnis': regie(`${e.wer && e.wer !== ich ? `Nur ${e.wer} weiß das` : 'Nur du weißt das'}: ${e.text}`, 'geheim'); break
    case 'diskussion': regie(`Gespräch, Runde ${e.runde}${e.von ? ` von ${e.von}` : ''}`); if (e.runde === 1) ton.klang('morgen'); break
    case 'sagt':
      if (e.dunkel) { sprecher = null; dunkleBlase(e.text); ton.klang('stimme'); break }
      sprecher = e.von; blase(e.von, e.text, { an: e.an }); if (e.von !== ich) ton.klang('stimme'); break
    case 'im-dunkeln': regie(e.wer && e.wer !== ich ? `Die Stimme im Dunkeln eben war ${e.wer}.` : 'Die Stimme im Dunkeln eben warst du. Niemand sonst weiß das.', 'geheim'); break
    case 'licht': regie(e.text); dunkel = false; zeigeSzene(); break
    case 'schweigt': blase(e.von, `${e.von === ich ? 'Du schweigst' : `${e.von} schweigt`}.`, { still: true }); break
    case 'abstimmung': regie(e.text, 'schwer'); break
    case 'stimme': blase(e.von, e.von === ich ? `Dein Zettel: ${e.fuer ?? 'niemand'}.` : (e.fuer ? `stimmt für ${e.fuer === ich ? 'dich' : e.fuer}.` : 'stimmt nicht ab.'), { still: true }); break
    case 'eingesperrt': regie(`${e.name} kommt in den Keller. ${e.name} war ${ROLLE[e.rolle]}.`, 'schwer'); ton.klang('eingesperrt'); if (e.name === ich) regie(status?.lan ? GEIST_LAN : 'Du sitzt im Keller. Als Geist siehst du ab jetzt alles: jeden Platz, jede Beobachtung, jeden Zettel.', 'ende'); break
    case 'niemand': regie(`Niemand kommt in den Keller${e.gleichstand ? ' (Gleichstand)' : ''}.`); break
    case 'ende': regie(e.sieger === 'schueler' ? `Die Schüler haben gewonnen. Der Schatten war ${e.schatten}.` : `Der Schatten hat gewonnen. Es war ${e.schatten}.`, 'ende'); ton.klang(e.sieger === 'schueler' ? 'ende-schueler' : 'ende-schatten'); break
  }
  tipp(hinweisSchluessel(e, ich))
  zeigeTafel()
}

// Schluss-Karte unter der Wahrheit; die Bilanz ueber alle Partien kommt vom Server im Status (nur Mitspielen)
function zeigeSoLiefEs() {
  const zeilen = soLiefEs(gesehen, status?.spieler ?? null)
  if (!zeilen.length) return
  soKarte = karte('morgen solief', 'So lief es')
  zeilen.forEach((t, i) => kartenZeile(soKarte, t, i === 0 ? 'schwer' : ''))
  zeigeBilanz()
}
function zeigeBilanz() {
  if (!soKarte || soKarte.dataset.bilanz || !status?.bilanz) return
  soKarte.dataset.bilanz = '1'
  kartenZeile(soKarte, status.bilanz, 'bilanz')
}

// --- Spurentafel: was ich ueber die letzte Nacht sicher weiss -------------------------------
function merke(e) {
  const ich = status?.spieler
  if (e.art === 'nacht') { wissen = leeresWissen(e.nacht); return }
  switch (e.art) {
    case 'platz': wissen.plaetze[e.wer] = e.ort; if (e.wer === ich) wissen.zeilen.push({ k: 'geheim', t: `Du: ${BEI[e.ort]}` }); break
    case 'beweis':
      if (e.ort === status?.klassenbuch) { const m = /„(\w+) – (.+)\.“/.exec(e.text); if (m) wissen.plaetze[m[1]] = m[2] }
      else { const m = /Hier standen? letzte Nacht (.+?)\./.exec(e.text); if (m && !/niemand/.test(m[1])) for (const n of m[1].split(' und ')) wissen.plaetze[n] = e.ort; if (/Tintenpunkte/.test(e.text)) wissen.durchgang.add(e.ort) }
      wissen.funde.push(`Beweis (${e.von}): ${e.text}`)
      break
    case 'beobachtung':
      if (e.wer === ich || status?.zuschauen || status?.geist) {
        if (e.typ === 'gesehen') wissen.plaetze[e.name] = e.ort
        if (e.durchgang) wissen.durchgang.add(e.ort)
        if (e.typ === 'gesehen-alle') for (const n of e.namen || []) wissen.plaetze[n] = e.ort
        wissen.zeilen.push({ k: 'geheim', t: (e.wer !== ich ? `${e.wer} sieht: ` : '') + e.text })
      }
      break
    case 'schatten-waehlt': wissen.zeilen.push({ k: 'geheim', t: `${e.wer && e.wer !== ich ? `${e.wer} holt` : 'Du holst'} ${e.ziel}.` }); break
    case 'petze-prueft': wissen.zeilen.push({ k: 'geheim', t: `${e.wer && e.wer !== ich ? `${e.wer} erfährt` : 'Erfahren'}: ${e.ziel} ist ${ROLLE[e.rolle]}.` }); break
    case 'pruefung': wissen.zeilen.push({ k: 'geheim', t: `${e.wer && e.wer !== ich ? `${e.wer} prüft` : 'Geprüft'}: ${e.ziel} ist ${e.istSchatten ? 'DER SCHATTEN' : 'kein Schatten'}.` }); break
    case 'verschwunden': wissen.opfer = e.name; break
    case 'fund':
      wissen.funde.push(e.text)
      if (e.typ === 'spur') { wissen.spur = { ort: e.ort, richtung: e.richtung }; if (wissen.opfer) wissen.plaetze[wissen.opfer] = e.ort }   // die Spur verraet den Platz des Opfers
      if (e.typ === 'staub') wissen.staub.add(e.ort)
      break
    case 'zettel': wissen.zettel = e.ort; wissen.funde.push(`Zettel: ${e.text}`); break
    case 'hausmeister': case 'glocke': case 'stromausfall': wissen.funde.push(e.text); break
    case 'sagt': if (e.behauptet && e.nacht === wissen.nacht) wissen.behauptet[e.von] = e.behauptet; break
    case 'ergebnis':
      if (e.ort === status?.klassenbuch) { if (e.name && e.platz) wissen.plaetze[e.name] = e.platz }
      else { for (const n of e.namen || []) wissen.plaetze[n] = e.ort; if (e.durchgang) wissen.durchgang.add(e.ort) }
      wissen.zeilen.push({ k: 'geheim', t: e.text })
      break
  }
}

function zeigeSzene() {
  if (!status) return
  const namen = Object.keys(status.figuren || {})
  if (!pulte) { pulte = {}; namen.forEach((n, i) => { pulte[n] = i }) }
  const l = layout({ phase: status.phase, namen, lebende: status.lebende, verschwunden: status.verschwunden, keller: status.keller, spieler: status.spieler, zuschauen: status.zuschauen, plaetze: wissen.plaetze, opfer: wissen.opfer, pulte })
  $('szene').setAttribute('aria-label', beschreibeSzene({ phase: status.phase, nacht: status.nacht, lebende: status.lebende, verschwunden: status.verschwunden, keller: status.keller, spieler: status.spieler, plaetze: wissen.plaetze }))
  szene.setze({ layout: l, looks: status.figuren, spieler: status.spieler, spur: wissen.spur, staub: new Set([...wissen.staub, ...wissen.durchgang]), zettel: !!wissen.zettel, sprecher, ende: status.phase === 'ende', phase: status.phase, daemmerung: einstellungen.daemmerung, stromausfall: dunkel })
  $('lampe').classList.toggle('aus', status.phase === 'nacht' || dunkel)
}

function zeigeTafel() {
  if (!status) return
  zeigeSzene()
  $('nachtnr').textContent = wissen.nacht ? `Nacht ${wissen.nacht}` : ''
  const plan = $('raumplan'); plan.innerHTML = ''
  const orte = status.orte || Object.keys(BEI)
  for (const o of orte) {
    const d = document.createElement('div'); d.className = 'ort'
    const wer = Object.entries(wissen.plaetze).filter(([, ort]) => ort === o).map(([n]) => n)
    if (wer.includes(status.spieler)) d.classList.add('ich')
    const n = document.createElement('div'); n.className = 'n'; n.textContent = o; d.appendChild(n)
    const leute = document.createElement('div'); leute.className = 'leute'
    for (const w of wer) leute.appendChild(avatar(w, status.figuren[w], 2))
    d.appendChild(leute)
    if (wissen.opfer && wissen.plaetze[wissen.opfer] === o) marke(d, 'opfer', `${wissen.opfer} weg`)
    if (wissen.spur?.ort === o) marke(d, 'spur', `Tinte ${RICHTUNG[wissen.spur.richtung] || ''}`)
    if (wissen.staub.has(o) || wissen.durchgang.has(o)) marke(d, 'staub', 'Durchgang')
    if (wissen.zettel === o) marke(d, 'nein', 'kein Schatten')
    plan.appendChild(d)
  }
  const unbekannt = (status.lebende || []).concat(wissen.opfer ? [wissen.opfer] : []).filter((n) => !(n in wissen.plaetze))
  let hinweis = plan.nextElementSibling?.classList.contains('planhinweis') ? plan.nextElementSibling : null
  if (!hinweis) { hinweis = document.createElement('p'); hinweis.className = 'planhinweis'; plan.after(hinweis) }
  hinweis.textContent = wissen.nacht ? (unbekannt.length ? `Platz unbekannt: ${unbekannt.join(', ')}` : 'Alle Plätze bekannt.') : 'Nachts siehst du hier, wer wo stand.'
  fuelle($('wissen'), wissen.zeilen.map((z) => [z.t, z.k]), 'Noch nichts. Nachts bekommst du etwas mit.')
  fuelle($('funde'), wissen.funde.map((t) => [t, 'fund']), 'Noch keine.')
  // Behauptungen gegen das, was ich sicher weiss
  const ul = $('behauptungen'); ul.innerHTML = ''
  const namen = Object.keys(wissen.behauptet)
  if (!namen.length) { const li = document.createElement('li'); li.className = 'leer'; li.textContent = 'Noch nichts behauptet.'; ul.appendChild(li) }
  for (const n of namen) {
    const b = wissen.behauptet[n], w = wissen.plaetze[n]
    const li = document.createElement('li'); li.className = 'behauptung'
    const links = document.createElement('span'); links.textContent = `${n === status.spieler ? 'Du' : n}: ${BEI[b] || b}`
    const rechts = document.createElement('span'); rechts.className = 'w'
    if (w && w !== b) { li.classList.add('widerspruch'); rechts.textContent = `⚠ war ${BEI[w] || w}` }
    else if (w) { li.classList.add('passt'); rechts.textContent = '✓ stimmt' }
    else rechts.textContent = 'ungeprüft'
    li.appendChild(links); li.appendChild(rechts); ul.appendChild(li)
  }
}

// --- Hefte: nach der Partie zeigen, wie die Figuren dich sehen ---------------------------
function zeigeHefte(eintraege) {
  for (const [n, e] of Object.entries(eintraege)) {
    const k = karte('heft', `${n} schreibt ins Heft`)
    kartenZeile(k, e.eintrag)
    const v = Object.entries(e.vertrauen || {}).map(([p, w]) => `${p === status?.spieler ? 'dir' : p} ${w > 0 ? '+' : ''}${w}`).join(' · ')
    if (v) { const d = document.createElement('div'); d.className = 'vertrauen'; d.textContent = `Vertrauen: ${v}`; k.appendChild(d) }
  }
  unten()
}
async function hefteLesen() {
  const r = await fetch('/hefte'); const d = await r.json()
  if (d.fehler) { $('hinweis').textContent = d.fehler; return }
  const k = karte('heft', 'Die Hefte (alle Partien)')
  for (const [n, liste] of Object.entries(d)) {
    if (!liste.length) continue
    const letzter = liste.at(-1)
    kartenZeile(k, `${n} (${liste.length} ${liste.length === 1 ? 'Eintrag' : 'Einträge'}), zuletzt ${letzter.datum}: ${letzter.eintrag}`)
  }
  if (!k.querySelector('p')) kartenZeile(k, 'Noch leer. Nach der ersten Partie mit echten Figuren steht hier etwas.')
}
$('heftknopf').onclick = hefteLesen
// --- Protokoll: die ganze Partie als Markdown-Datei (ohne Hefte, ohne Schluessel) ------------
async function protokollSpeichern() {
  let text
  if (DEMO) text = leiter?.protokoll()
  else {
    const r = await fetch('/protokoll')
    if (!r.ok) { $('fehler').textContent = (await r.json().catch(() => ({}))).fehler || 'Kein Protokoll'; return }
    text = await r.text()
  }
  if (!text) { $('fehler').textContent = 'Das Protokoll gibt es erst nach der Partie'; return }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = 'nachsitzen-protokoll.md'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
$('protokollknopf').onclick = protokollSpeichern
function marke(d, klasse, text) { const m = document.createElement('div'); m.className = `marke ${klasse}`; m.textContent = text; d.appendChild(m) }
function fuelle(ul, eintraege, leer) {
  ul.innerHTML = ''
  if (!eintraege.length) { const li = document.createElement('li'); li.className = 'leer'; li.textContent = leer; ul.appendChild(li); return }
  for (const [t, k] of eintraege) { const li = document.createElement('li'); li.className = k; li.textContent = t; ul.appendChild(li) }
}

// --- Tippt-Anzeige -------------------------------------------------------------------
function zeigeTippt(von, fertig) {
  if (fertig) { tippende.get(von)?.remove(); tippende.delete(von); return }
  if (tippende.has(von)) return
  const d = document.createElement('div'); d.className = 'tippt'
  d.innerHTML = `${von} überlegt<i></i><i></i><i></i>`
  tippende.set(von, d); verlauf.appendChild(d); unten()
}

// --- Klasse ---------------------------------------------------------------------------
function zeigeKlasse() {
  const ul = $('klasse'); ul.innerHTML = ''
  const alle = [...status.lebende, ...status.verschwunden, ...status.keller]
  for (const n of alle) {
    const li = document.createElement('li')
    const weg = status.verschwunden.includes(n), keller = status.keller.includes(n)
    if (weg || keller) li.classList.add('weg'); if (keller) li.classList.add('keller')
    li.appendChild(avatar(n, status.figuren[n], 3))
    const t = document.createElement('div')
    const name = document.createElement('div'); name.className = 'n'; name.textContent = n === status.spieler ? `${n} (du)` : n
    const s = document.createElement('div'); s.className = 's'
    s.textContent = keller ? 'im Keller' : weg ? 'verschwunden' : 'im Raum'
    if (status.rollen?.[n] && (keller || status.phase === 'ende' || status.zuschauen)) s.textContent += ` · ${ROLLE[status.rollen[n]]}`
    t.appendChild(name); t.appendChild(s); li.appendChild(t); ul.appendChild(li)
  }
  $('phase').textContent = status.phase === 'ende' ? 'Die Tür geht auf.' : `${PHASE[status.phase] || ''}${status.nacht ? ` · Nacht ${status.nacht}` : ''}${status.pausiert ? ' · angehalten' : ''}`
  $('lampe').classList.toggle('aus', status.phase === 'nacht' || dunkel)
  $('neu').hidden = LAN_GAST && status.phase !== 'ende'   // im WLAN-Spiel startet nur der Gastgeber neu
  $('heftknopf').hidden = !(status.hefte && status.phase === 'ende')
  $('protokollknopf').hidden = status.phase !== 'ende' || LAN_GAST   // /protokoll gibt es nur am Rechner des Gastgebers
  if (status.rolle && !$('meinerolle').textContent) $('meinerolle').textContent = `Deine Rolle: ${ROLLE[status.rolle]}. ${ROLLE_ERKLAERT[status.rolle] || ''}`
}

// --- Eingabe -------------------------------------------------------------------------
let letzteFrage = null
let fristUhr = null, fristFuer = null, fristSpan = null
// LAN-Modus: Restzeit der Frage hinter dem Hinweis (die Frage traegt die Frist in Sekunden)
function zeigeFrist(w) {
  const schluessel = w?.frist != null ? JSON.stringify({ ...w, frist: 0 }) : null   // dieselbe Frage, auch wenn die Restzeit neu kommt
  if (schluessel !== fristFuer) {
    clearInterval(fristUhr); fristUhr = null; fristFuer = schluessel; fristSpan = null
    if (schluessel && w.frist > 0) {
      const ende = Date.now() + w.frist * 1000
      const span = fristSpan = document.createElement('span'); span.className = 'frist'
      const tick = () => { const rest = Math.max(0, Math.round((ende - Date.now()) / 1000)); span.textContent = ` · noch ${rest} s`; if (!rest) clearInterval(fristUhr) }
      tick(); fristUhr = setInterval(tick, 1000)
    }
  }
  if (fristSpan) $('hinweis').appendChild(fristSpan)
}
function zeigeWarte(w) { zeigeFrage(w); zeigeFrist(w) }
function zeigeFrage(w) {
  const sagen = $('sagen'), wahl = $('wahl'), hinweis = $('hinweis')
  sagen.hidden = true; wahl.hidden = true; wahl.innerHTML = ''
  if (!w) { letzteFrage = null; hinweis.textContent = status?.spieler && status.phase !== 'ende' ? 'Die anderen reden …' : ''; return }
  tipp(warteSchluessel(w))
  if (w.art === 'sagen') {
    hinweis.textContent = w.pflicht ? 'Sag einen Satz zum Anfang.' : (w.dunkel || dunkel) ? 'Du bist dran. Stromausfall: Niemand sieht, wer spricht. Sag etwas oder schweig.' : 'Du bist dran. Sag etwas oder schweig.'
    const an = $('an'); an.innerHTML = '<option value="">an alle</option>'
    for (const n of w.andere) { const o = document.createElement('option'); o.value = n; o.textContent = `zu ${n}`; an.appendChild(o) }
    an.hidden = !!(w.dunkel || dunkel)   // im Dunkeln kann man niemanden direkt ansprechen
    $('schweigen').hidden = w.pflicht
    sagen.hidden = false; $('text').focus()
    return
  }
  wahl.hidden = false
  if (w.art === 'nacht') {
    hinweis.textContent = 'Nacht. Wo stellst du dich hin? Die Plätze liegen von links (Tür) nach rechts (Fenster).'
    for (const o of w.orte) ortKnopf(wahl, o, () => {
      if (w.aufgabe === 'verstecken') return sende({ platz: o })
      wahl.innerHTML = ''
      hinweis.textContent = `Du stehst ${BEI[o] || o}. ${w.aufgabe === 'holen' ? 'Wen holst du? Dein Weg dorthin hinterlässt Spuren.' : w.aufgabe === 'erfragen' ? 'Von wem willst du die Rolle erfahren?' : 'Wen prüfst du?'}`
      let verwischen = false
      if (w.verwischen) { const b = knopf(wahl, 'Spur verwischen: aus', () => { verwischen = !verwischen; b.textContent = `Spur verwischen: ${verwischen ? 'an' : 'aus'}`; b.classList.toggle('leise', !verwischen) }, 'leise'); b.title = 'Einmal pro Partie. Keine Richtung, kein Kreidestaub, aber Nachbarn merken, dass du lange weg warst.' }
      for (const n of w.optionen) knopf(wahl, n, () => sende({ platz: o, ziel: n, verwischen }))
      wahl.querySelector('button:not(.leise)')?.focus()
    })
  } else if (w.art === 'zeigen') {
    hinweis.textContent = `Willst du dein Ergebnis allen vorzeigen? „${w.ergebnis}“ Vorgezeigt gilt es als bewiesen.`
    knopf(wahl, 'Vorzeigen', () => sende({ zeigen: true }))
    knopf(wahl, 'Für mich behalten', () => sende({ zeigen: false }), 'leise')
  } else if (w.art === 'untersuchen') {
    hinweis.textContent = `Du darfst heute einen Platz oder das Klassenbuch untersuchen (noch ${w.uebrig ?? '?'} Mal in dieser Partie). Alle sehen, was du dir ansiehst, nur du siehst das Ergebnis.`
    for (const o of w.orte) (BEI[o] ? ortKnopf : knopf)(wahl, o, () => sende({ ort: o }))
    knopf(wahl, 'Nichts untersuchen', () => sende({ ort: null }), 'leise')
  } else if (w.art === 'stimme') {
    hinweis.textContent = 'Wer soll in den Keller? Dein Zettel bleibt geheim, bis alle abgegeben haben.'
    for (const n of w.optionen) knopf(wahl, n, () => sende({ fuer: n }))
    knopf(wahl, 'niemand', () => sende({ fuer: null }), 'leise')
  }
  // Fokus nur bei einer neuen Frage, nicht bei jedem Status-Update (sonst springt er zurueck)
  const schluessel = JSON.stringify(w)
  if (schluessel !== letzteFrage) wahl.querySelector('button:not(.leise)')?.focus()
  letzteFrage = schluessel
}
function knopf(wo, text, tu, extra = '') { const b = document.createElement('button'); b.className = `knopf ${extra}`; b.type = 'button'; b.textContent = text; b.onclick = tu; wo.appendChild(b); return b }
function ortKnopf(wo, ort, tu) {
  const b = knopf(wo, ort, tu, 'ortknopf')
  const s = document.createElement('small'); s.textContent = ORT_TIPP[ort] || ''; b.appendChild(s)
}

async function sende(aktion) {
  if (DEMO) { const d = leiter?.aktion(aktion) ?? { ok: false, fehler: 'Keine laufende Partie' }; $('fehler').textContent = d.ok ? '' : d.fehler; return }
  for (const b of document.querySelectorAll('#eingabe button')) b.disabled = true
  if (LAN_GAST) {
    try { const d = await lanAnfrage('/lan/aktion', aktion); $('fehler').textContent = d.ok ? '' : d.fehler }
    finally { for (const b of document.querySelectorAll('#eingabe button')) b.disabled = false }
    return
  }
  try {
    const r = await fetch('/aktion', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(aktion) })
    const d = await r.json()
    $('fehler').textContent = d.ok ? '' : d.fehler
  } finally { for (const b of document.querySelectorAll('#eingabe button')) b.disabled = false }
}
$('sagen').onsubmit = (ev) => { ev.preventDefault(); const text = $('text').value.trim(); if (!text) return; $('text').value = ''; sende({ art: 'sagt', text, an: $('an').value || null }) }
$('schweigen').onclick = () => sende({ art: 'schweigt' })

// --- Start und Verbindung --------------------------------------------------------------
function frisch() { gesehen = []; soKarte = null; hoechsteNr = -1; verlauf.innerHTML = ''; tippende = new Map(); karten = { privat: null, morgen: null }; wissen = leeresWissen(0); pulte = null; sprecher = null; schreckeBenutzt = []; dunkel = false; $('meinerolle').textContent = '' }
// uebung: gefuehrte Partie mit Skript-Figuren und Tipps (kostet nichts, schreibt keine Hefte)
async function starten(zuschauen, uebung = false) {
  const name = $('name').value.trim()
  if (!zuschauen && !name) { $('name').focus(); return }
  const neueTour = () => { uebungAktiv = uebung; $('r-tipps').hidden = !uebung; if (uebung) { tour = tutorial([]); try { localStorage.removeItem(TUTORIAL_SPEICHER) } catch {} } }
  if (DEMO) {
    let d
    try { d = (await lokal()).partie({ name, zuschauen, uebung }) } catch (f) { alert(f.message); return }
    frisch(); neueTour(); status = d
    $('start').hidden = true; $('raum').hidden = false; $('eingabe').hidden = zuschauen
    return
  }
  const r = await fetch('/partie', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(uebung ? { name, uebung: true } : { name, zuschauen, besetzung: besetzung() }) })
  const d = await r.json()
  if (d && d.fehler) { alert(d.fehler); return }
  frisch(); neueTour()
  $('start').hidden = true; $('raum').hidden = false; $('eingabe').hidden = zuschauen
  verbinde()
}
// Eigene Figuren und Besetzung (fehlt der Server-Teil, bleibt alles wie bisher)
if (!DEMO) starteEditor({ onAenderung: (ok) => { for (const b of document.querySelectorAll('#startform button[type="submit"], #zuschauen')) b.disabled = !ok } }).catch(() => {})
$('startform').onsubmit = (ev) => { ev.preventDefault(); starten(false) }
$('zuschauen').onclick = () => starten(true)
$('uebung').onclick = () => starten(false, true)
$('neu').onclick = () => { if (LAN_GAST) { gast?.zurLobby(); $('neu').hidden = true; return } $('tempo').hidden = true; $('protokollknopf').hidden = true; $('heftknopf').hidden = true; $('raum').hidden = true; $('eingabe').hidden = true; $('start').hidden = false; $('neu').hidden = true; quelle?.close(); quelle = null; leiter?.beenden() }

// Was mit jeder Nachricht passiert, egal ob sie vom Server-Stream oder vom lokalen Spielleiter kommt
const EMPFANG = {
  status: (s) => {
    status = s
    if (!status) { if (LAN_GAST && !$('raum').hidden) gast?.zurLobby(); return }   // LAN-Partie abgebrochen: zurueck in die Lobby
    // LAN: sobald die Partie laeuft und das Geraet einen Platz hat, von der Lobby in den Raum
    if (LAN_GAST && status.spieler && $('raum').hidden && status.phase !== 'ende') zurSpielansicht()
    uebungAktiv = !!s.uebung; $('r-tipps').hidden = !uebungAktiv
    zeigeKlasse(); zeigeTafel(); zeigeWarte(status.warte); zeigeBilanz(); zeigeTempo()
  },
  ereignis: (e) => zeigeEreignis(e),
  tippt: (d) => zeigeTippt(d.von, d.fertig),
  warte: (w) => zeigeWarte(w),
  hefte: (h) => zeigeHefte(h),
  deckel: (d) => { regie(d.text, 'ende'); $('fehler').textContent = d.text },
  lobby: (d) => { gast?.lobby(d); gastgeber?.zeige(d) },
  frist: (d) => regie(d.text, 'geheim'),
  uebergeben: (d) => { quelle?.close(); quelle = null; gast?.weg(d.text) },
  ersetzt: () => { quelle?.close(); quelle = null; $('fehler').textContent = 'Dieser Platz ist jetzt auf einem anderen Gerät offen. Lade neu, um hier weiterzuspielen.' },
}
function zurSpielansicht() { $('lan').hidden = true; $('start').hidden = true; $('raum').hidden = false; $('eingabe').hidden = false }
function verbinde() {
  quelle?.close()
  quelle = new EventSource(LAN_GAST ? ereignisUrl() : '/ereignisse')
  for (const [art, tu] of Object.entries(EMPFANG)) quelle.addEventListener(art, (m) => tu(JSON.parse(m.data)))
}
async function lokal() {
  if (leiter) return leiter
  const { lokalerSpielleiter } = await import('./lokal.js')
  leiter = lokalerSpielleiter()
  for (const [art, tu] of Object.entries(EMPFANG)) leiter.an(art, tu)
  return leiter
}

if (DEMO) {
  $('demobanner').hidden = false
  $('werbung').innerHTML = 'Sechs Mitschüler als <b>Skript-Figuren</b>: Sie nennen ihre Plätze, geben weiter, was sie nachts gesehen haben, halten Behauptungen gegen Beobachtungen und lügen, wenn sie der Schatten sind. Einer von euch ist <b>der Schatten</b>. Vielleicht du.'
  $('kostenhinweis').textContent = 'Diese Demo kostet nichts und schickt nichts weg: Die Figuren sind Skripte, die Partie läuft nur in deinem Browser.'
  // Impressum und Datenschutz gelten nur fuer die oeffentliche Demo unter stefanpaun.page
  if (/(^|\.)stefanpaun\.page$|^stefan-paun\.github\.io$/i.test(location.hostname)) $('recht').hidden = false
}

// Laeuft schon eine Partie (Seite neu geladen)? Dann direkt rein.
if (LAN_GAST) {
  document.body.classList.add('lan-gast')
  $('neu').textContent = 'Zur Lobby'
  gast = lanGast({ verbinde, zurSpielansicht })
  gast.start().catch((f) => { $('lanfehler').textContent = f.message })
} else if (!DEMO) fetch('/status').then((r) => r.json()).then((s) => {
  if (!s || s.phase === 'ende') return
  // LAN-Partie am Rechner des Gastgebers: nur Oeffentliches, keine Eingabe
  status = s; frisch(); $('start').hidden = true; $('raum').hidden = false; $('eingabe').hidden = s.zuschauen || !s.spieler; $('neu').hidden = !s.lan; verbinde()
}).catch(() => {})
if (!DEMO && !LAN_GAST) lanGastgeber().then((g) => { gastgeber = g }).catch(() => {})
