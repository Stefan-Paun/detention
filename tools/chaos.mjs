// Chaos-Gehirne: waehlen in jeder Frage irgendeine ERLAUBTE Antwort, auch wenn sie unvernuenftig ist.
// Danach prueft `pruefePartie` die ganze Partie gegen acht Eigenschaften (kein Netz, keine Kosten).
// Aufruf: node tools/chaos.mjs [anzahl] [startwert]
// Figurenzahl, Regeln und Menschen haengen nur am Startwert: `npm run chaos -- 1 <startwert>` stellt einen Fund nach.

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { zufall } from '../spiel/zufall.mjs'
import * as P from '../spiel/partie.mjs'
import { GLEICHSTAND, abweichungen } from '../spiel/regeln.mjs'
import { SCHATTEN } from '../spiel/rollen.mjs'
import { ORTE, ORT_NAMEN, KLASSENBUCH, bei } from '../spiel/welt.mjs'
import { spieleBisZumEnde } from '../spiel/schleife.mjs'
import { ALLE_NAMEN } from './balance.mjs'

// --- Das Chaos-Gehirn --------------------------------------------------------------------

// Wie oft tut die Figur das Seltene? Bewusst hoch. `lieblingsplatz`: dort steht sie immer (null = irgendwo).
export const ANTEILE = Object.freeze({ enthaltung: 0.5, schweigen: 0.4, verwischen: 0.5, untersuchen: 0.7, vorzeigen: 0.8, lieblingsplatz: null })

const SAETZE = ['Mir ist kalt.', 'Ich war am Fenster.', 'Ich stand bei der Tür.', 'Ich war bei den Pulten, die ganze Nacht.', 'Das glaube ich nicht.', '…']

// Schnittstelle wie in spiel/schleife.mjs. `zufall` ist der eigene Zufall des Chaos, nicht der der Partie.
export function chaosGehirn(name, rolle, zufall, anteile = {}) {
  const a = { ...ANTEILE, ...anteile }
  const oft = (anteil) => zufall.zahl() < anteil
  const andere = (liste) => liste.filter((n) => n !== name)
  // Eine Behauptung ist frei gewaehlt (auch gelogen); ohne Behauptung liest die Schleife den Platz aus dem Satz
  const satz = (lebende) => ({ text: zufall.aus(SAETZE), an: oft(0.5) ? zufall.aus(andere(lebende)) : null, ...(oft(0.5) ? { behauptet: zufall.aus(ORT_NAMEN) } : {}) })
  return {
    name,
    abend(sicht, lebende) { return satz(lebende) },
    nacht(sicht, lebende, { orte, ziele, verwischen }) {
      return { platz: a.lieblingsplatz ?? zufall.aus(orte), ziel: zufall.aus(ziele), ...(rolle === SCHATTEN ? { verwischen: verwischen && oft(a.verwischen) } : {}) }
    },
    untersuchen(sicht, lebende, { orte }) { return oft(a.untersuchen) ? { ort: zufall.aus(orte) } : null },
    zeigen() { return oft(a.vorzeigen) },
    diskussion(sicht, lebende) { return oft(a.schweigen) ? { art: 'schweigt' } : { art: 'sagt', ...satz(lebende) } },
    abstimmung(sicht, lebende, { kandidaten = null } = {}) {
      const wahl = andere(kandidaten ?? lebende)
      return { fuer: !wahl.length || oft(a.enthaltung) ? null : zufall.aus(wahl) }
    },
  }
}

// --- Eine Chaos-Partie --------------------------------------------------------------------

// Aufstellung aus dem Startwert: 4 bis 8 Figuren, Regeln (jede vierte Partie ganz im Standard), Menschen, Anteile.
export function aufstellung(startwert) {
  const z = zufall(startwert ^ 0x5bd1e995)
  const namen = ALLE_NAMEN.slice(0, 4 + z.bis(5))
  const regeln = {}
  if (z.zahl() >= 0.25) {
    const vielleicht = (k, werte) => { if (z.zahl() < 0.5) regeln[k] = z.aus(werte) }
    vielleicht('petze', [true, false])
    vielleicht('petzeAb', [4, 5, 6, 8])
    vielleicht('petzeJede', [1, 3])
    vielleicht('sprechrunden', [1, 3, 5])
    vielleicht('maxUntersuchungen', [0, 1, 2, 10])
    vielleicht('gleichstand', GLEICHSTAND)
    vielleicht('schlussNacht', [1, 2, 3])
    if (z.zahl() < 0.2) regeln.tagesereignisse = false
  }
  // Niemand, ein Mensch am eigenen Rechner oder bis zu vier im LAN (bei vier Figuren also auch einmal alle)
  const art = z.bis(3), spieler = art === 1 ? z.aus(namen) : null, menschen = art === 2 ? z.mischen(namen).slice(0, 1 + z.bis(4)) : null
  const anteile = {}
  for (const k of ['enthaltung', 'schweigen', 'verwischen', 'untersuchen', 'vorzeigen']) if (z.zahl() < 0.4) anteile[k] = z.aus([0, 1])
  if (z.zahl() < 0.15) anteile.lieblingsplatz = z.aus(ORT_NAMEN)
  return { namen, regeln, spieler, menschen, anteile }
}

export async function spieleChaos(startwert, { beobachter, partieZufall = zufall(startwert) } = {}) {
  const { namen, regeln, spieler, menschen, anteile } = aufstellung(startwert)
  const p = P.neuePartie(namen, partieZufall, { spieler, menschen, regeln })
  const eigener = zufall(startwert ^ 0x2545f491)
  const gehirne = Object.fromEntries(namen.map((n) => [n, chaosGehirn(n, p.rollen[n], eigener, anteile)]))
  return spieleBisZumEnde(p, gehirne, { zufall: partieZufall, beobachter })
}

// --- Die Eigenschaften ---------------------------------------------------------------------

export const EIGENSCHAFTEN = {
  1: 'genau ein Sieger, passend zu Rollen und Lebenden, rechtzeitig zu Ende',
  2: 'jede Figur ist genau einmal in lebende, keller oder verschwunden',
  3: 'Privates sieht nur die eigene Figur, jede Ereignisart ist eingeordnet',
  4: 'Beobachtungen, Funde, Zettel und Ergebnisse sind wahr',
  5: 'Verwischen, Untersuchen und Vorzeigen bleiben in ihren Grenzen',
  6: 'kein Mensch verschwindet in Nacht 1, solange es eine andere Wahl gibt',
  7: 'im Stromausfall bleibt der Sprecher verborgen, danach genau ein Licht',
  8: 'Ereignisnummern lückenlos, nach dem Ende nur die Wahrheit',
}

// Wer darf welche Ereignisart sehen? Neue Arten hier bewusst einordnen, sonst schlaegt Eigenschaft 3 an.
//   alle = alle Figuren (auch Ausgeschiedene), raum = wer gerade lebt, wer/von/name = nur die Figur in diesem Feld
const SICHT = {
  start: 'alle', nacht: 'alle', verschwunden: 'alle', fund: 'alle', zettel: 'alle', hausmeister: 'alle', glocke: 'alle',
  stromausfall: 'alle', licht: 'alle', diskussion: 'alle', abstimmung: 'alle', zettelwahl: 'alle', eingesperrt: 'alle',
  niemand: 'alle', ende: 'alle', wahrheit: 'alle',
  sagt: 'raum', untersucht: 'raum', beweis: 'raum',
  rolle: 'name', platz: 'wer', 'schatten-waehlt': 'wer', pruefung: 'wer', 'petze-prueft': 'wer', beobachtung: 'wer', ergebnis: 'wer', 'im-dunkeln': 'wer',
  schweigt: (l) => (l.dunkel ? 'von' : 'raum'),    // im Dunkeln merkt niemand, wer schweigt
  stimme: (l) => (l.offen ? 'raum' : 'von'),       // geheim, ausser die Glocke hat gelaeutet
}

// Welche Felder eine Ereignisart tragen darf (zusaetzlich zu GRUNDFELDER). Ein neues Feld in einem oeffentlichen Ereignis
// koennte etwas Privates verraten, darum auch hier: bewusst eintragen, sonst schlaegt Eigenschaft 3 an.
const GRUNDFELDER = ['nr', 'nacht', 'phase', 'art', 'sichtbar']
const FELDER = {
  start: ['text'], nacht: ['text'], verschwunden: ['name', 'ort', 'text'], fund: ['typ', 'ort', 'richtung', 'verwischt', 'text'],
  zettel: ['ort', 'text'], hausmeister: ['text'], glocke: ['text'], stromausfall: ['text'], licht: ['text'], diskussion: ['runde', 'von'],
  abstimmung: ['text', 'offen', 'stichwahl'], zettelwahl: ['stimmen'], eingesperrt: ['name', 'rolle', 'zaehler', 'los'], niemand: ['gleichstand', 'zaehler'],
  ende: ['sieger', 'schatten', 'grund'], wahrheit: ['rollen', 'naechte', 'imDunkeln'],
  sagt: ['von', 'an', 'text', 'behauptet', 'dunkel'], untersucht: ['von', 'ort'], beweis: ['von', 'ort', 'text'], schweigt: ['von'], stimme: ['von', 'fuer'],
  rolle: ['name', 'rolle'], platz: ['wer', 'ort'], 'schatten-waehlt': ['wer', 'ziel', 'verwischt'], pruefung: ['wer', 'ziel', 'istSchatten'],
  'petze-prueft': ['wer', 'ziel', 'rolle'], beobachtung: ['wer', 'typ', 'ort', 'name', 'namen', 'richtung', 'durchgang', 'text'],
  ergebnis: ['wer', 'ort', 'name', 'platz', 'namen', 'durchgang', 'text'], 'im-dunkeln': ['wer', 'sagt'],
}

const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const gleicheMenge = (a, b) => gleich([...(a ?? [])].sort(), [...(b ?? [])].sort())
const idx = (ort) => ORT_NAMEN.indexOf(ort)

// Lage zweier Plaetze, absichtlich ohne die Hilfen aus welt.mjs nachgerechnet
const seite = (von, ziel) => (idx(ziel) === idx(von) ? 'gleich' : idx(ziel) < idx(von) ? 'tuer' : 'fenster')
const zwischen = (ort, a, b) => idx(ort) > Math.min(idx(a), idx(b)) && idx(ort) < Math.max(idx(a), idx(b))

// Wen und welche Plaetze nennt ein Text? Der Text ist, was die Figuren lesen: Er darf nichts Falsches dazusagen.
const maskiert = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const nenntNur = (text, namen, n) => gleicheMenge(Object.keys(n.plaetze).filter((x) => new RegExp(`(?<![\\p{L}\\p{N}])${maskiert(x)}(?![\\p{L}\\p{N}])`, 'u').test(text)), namen)
const nurPlatz = (text, ort) => ORT_NAMEN.every((o) => o === ort || !text.includes(bei(o)))
const beschreibung = (text, ort, feld) => text.toLowerCase().startsWith(ORTE[idx(ort)][feld].toLowerCase())

// Stimmt eine Beobachtung? n = Eintrag aus p.naechte. Liefert null oder den Fehler.
function beobachtungFalsch(e, n) {
  const hier = n.plaetze[e.wer], s = n.plaetze[n.schatten]
  const nah = (ort) => Math.abs(idx(ort) - idx(hier)) <= 1
  const andere = Object.keys(n.plaetze).filter((x) => x !== e.wer)
  switch (e.typ) {
    case 'gesehen':
      if (e.name === e.wer || !e.ort || n.plaetze[e.name] !== e.ort) return `${e.name} stand nicht ${bei(e.ort)}`
      if (!nah(e.ort)) return `${e.ort} ist von ${hier} aus nicht zu sehen`
      return e.text.includes(`${e.name} stand ${bei(e.ort)}`) && nenntNur(e.text, [e.name], n) ? null : 'der Text passt nicht zu den Feldern'
    case 'gesehen-alle': {
      const dort = andere.filter((x) => n.plaetze[x] === hier)
      if (hier !== 'Fenster' || e.ort !== hier || !gleicheMenge(e.namen, dort)) return 'am Fenster standen andere'
      return nenntNur(e.text, dort, n) && e.text.includes('niemand') === !dort.length ? null : 'der Text passt nicht zu den Feldern'
    }
    case 'schritte': {
      const r = seite(hier, s)
      if (e.richtung !== (r === 'gleich' ? 'nah' : r)) return 'die Schritte kamen aus einer anderen Richtung'
      return e.text.includes({ gleich: 'ganz nah', tuer: 'Türseite', fenster: 'Fensterseite' }[r]) ? null : 'der Text passt nicht zu den Feldern'
    }
    case 'bewegung':
      if (e.durchgang) return e.ort === hier && zwischen(e.ort, s, n.plaetze[n.opfer]) ? null : 'hier ist niemand durchgegangen'
      if (e.ort !== s || !nah(e.ort)) return 'dort hat sich niemand bewegt'
      return e.text.includes(s === hier ? 'direkt neben dir' : bei(s)) ? null : 'der Text passt nicht zu den Feldern'
    case 'nichts': return andere.some((x) => nah(n.plaetze[x])) ? 'es war doch jemand in der Nähe' : null
    default: return `unbekannter Typ „${e.typ}“`
  }
}

function fundFalsch(e, n) {
  const s = n.plaetze[n.schatten], o = n.plaetze[n.opfer], r = seite(o, s), richtung = r === 'gleich' ? 'hier' : r
  if (n.verwischt && e.typ !== 'spur') return 'nach dem Verwischen bleibt nur der Fleck'
  switch (e.typ) {
    case 'spur':
      if (e.ort !== o) return 'die Spur beginnt nicht am Platz des Opfers'
      if (!!e.verwischt !== n.verwischt || e.richtung !== (n.verwischt ? null : richtung)) return 'die Richtung der Spur stimmt nicht'
      if (!nenntNur(e.text, [n.opfer], n) || !e.text.includes(bei(o)) || !nurPlatz(e.text, o)) return 'der Text passt nicht zu den Feldern'
      if (!e.text.includes(n.verwischt ? 'verschmiert' : { gleich: 'am selben Platz', tuer: 'Richtung Tür', fenster: 'Richtung Fenster' }[r])) return 'der Text passt nicht zu den Feldern'
      if (n.verwischt || r === 'gleich') return null
      {
        // Am Satzende stehen die moeglichen Plaetze: „…: Tür, Tafel oder Pulte.“
        const genannt = e.text.slice(e.text.lastIndexOf(':') + 1).match(/\p{L}+/gu).filter((w) => w !== 'oder')
        return gleicheMenge(genannt, ORT_NAMEN.filter((x) => seite(o, x) === r)) ? null : 'die Spur nennt falsche Plätze'
      }
    case 'staub':
      if (!zwischen(e.ort, s, o)) return 'hier ist der Schatten nicht durchgegangen'
      return beschreibung(e.text, e.ort, 'staub') ? null : 'der Text beschreibt einen anderen Platz'
    case 'notiz':
      if (e.richtung !== richtung) return 'die Notiz nennt die falsche Seite'
      return e.text.includes({ gleich: 'direkt neben mir', tuer: 'von der Tür her', fenster: 'vom Fenster her' }[r]) ? null : 'der Text passt nicht zu den Feldern'
    default: return `unbekannter Typ „${e.typ}“`
  }
}

function ergebnisFalsch(e, n) {
  if (e.ort === KLASSENBUCH) {
    if (e.name === e.wer || !e.platz || n.plaetze[e.name] !== e.platz) return 'das Klassenbuch nennt einen falschen Platz'
    return e.text.includes(`${e.name} – ${e.platz}`) && nenntNur(e.text, [e.name], n) ? null : 'der Text passt nicht zu den Feldern'
  }
  if (idx(e.ort) < 0) return `unbekannter Ort „${e.ort}“`
  const dort = Object.keys(n.plaetze).filter((x) => n.plaetze[x] === e.ort)
  if (!gleicheMenge(e.namen, dort)) return `${bei(e.ort)} standen andere`
  if (e.durchgang !== zwischen(e.ort, n.plaetze[n.schatten], n.plaetze[n.opfer])) return 'der Durchgang stimmt nicht'
  return nenntNur(e.text, dort, n) && e.text.includes('niemand') === !dort.length && e.text.includes('Tintenpunkte') === e.durchgang && beschreibung(e.text, e.ort, 'detail') ? null : 'der Text passt nicht zu den Feldern'
}

// Geht eine beendete Partie Ereignis fuer Ereignis durch und liefert [{ nr, text }] der verletzten
// Eigenschaften (leer = alles in Ordnung). Der Stand (wer lebt, dunkel, offen) wird dabei selbst mitgefuehrt.
export function pruefePartie(p) {
  const funde = []
  const pruefe = (nr, ok, text) => { if (!ok) funde.push({ nr, text }) }
  const s = P.schatten(p)
  const maxNacht = P.MAX_NAECHTE
  const l = { lebende: [...p.namen], keller: [], verschwunden: [], dunkel: false, offen: false }
  const imDunkeln = [], verwischt = [], untersucht = {}
  let heute = { platz: {}, wahl: null, beobachter: new Set(), spuren: 0, untersucht: new Set(), ergebnis: {}, gezeigt: new Set() }
  const sichten = Object.fromEntries(p.namen.map((n) => [n, new Set(P.verlaufFuer(p, n))]))
  const vorbei = () => !l.lebende.includes(s) || l.lebende.length <= 2

  p.ereignisse.forEach((e, i) => {
    const wo = `Ereignis ${i} (${e.art}, Nacht ${e.nacht})`
    pruefe(8, e.nr === i, `${wo}: trägt die Nummer ${e.nr}`)

    // 3: Wer sieht es?
    const regel = Object.hasOwn(SICHT, e.art) ? SICHT[e.art] : null
    if (!regel) pruefe(3, false, `${wo}: unbekannte Ereignisart, bitte in SICHT einordnen`)
    else {
      const art = typeof regel === 'function' ? regel(l) : regel
      const soll = art === 'alle' ? p.namen : art === 'raum' ? l.lebende : [e[art]]
      const ist = p.namen.filter((n) => sichten[n].has(e))
      pruefe(3, gleicheMenge(ist, soll) && gleicheMenge(e.sichtbar, soll), `${wo}: sichtbar für ${ist.join(', ') || 'niemanden'}, erlaubt ist ${soll.join(', ')}`)
      const fremd = Object.keys(e).filter((k) => !GRUNDFELDER.includes(k) && !FELDER[e.art].includes(k))
      pruefe(3, !fremd.length, `${wo}: unbekannte Felder ${fremd.join(', ')}, bitte in FELDER einordnen`)
    }

    const nacht = p.naechte.find((n) => n.nacht === e.nacht)
    // 4: Jede Aussage ueber die Nacht gegen die echten Plaetze
    const wahr = (falsch) => {
      if (!nacht) return pruefe(4, false, `${wo}: zu dieser Nacht gibt es keine Plätze`)
      const fehler = falsch(e, nacht)
      pruefe(4, !fehler, `${wo}: ${fehler}`)
    }

    switch (e.art) {
      case 'rolle': pruefe(4, e.rolle === p.rollen[e.name], `${wo}: falsche Rolle für ${e.name}`); break
      case 'nacht':
        pruefe(1, !vorbei(), `${wo}: es wird Nacht, obwohl die Partie entschieden ist`)
        pruefe(1, !p.regeln.schlussNacht || e.nacht <= p.regeln.schlussNacht, `${wo}: nach der Schlussnacht ${p.regeln.schlussNacht} geht es weiter`)
        pruefe(7, !l.dunkel, `${wo}: nach dem Stromausfall kam kein Licht`)
        l.dunkel = false; l.offen = false
        heute = { platz: {}, wahl: null, beobachter: new Set(), spuren: 0, untersucht: new Set(), ergebnis: {}, gezeigt: new Set() }
        break
      case 'platz': heute.platz[e.wer] = e.ort; break
      case 'schatten-waehlt':
        pruefe(1, e.wer === s, `${wo}: ${e.wer} ist nicht der Schatten`)
        heute.wahl = e
        if (e.verwischt) verwischt.push(e.nacht)
        break
      case 'pruefung': pruefe(4, e.istSchatten === (p.rollen[e.ziel] === SCHATTEN), `${wo}: falsches Ergebnis über ${e.ziel}`); break
      case 'petze-prueft': pruefe(4, e.rolle === p.rollen[e.ziel], `${wo}: falsche Rolle für ${e.ziel}`); break
      case 'beobachtung': heute.beobachter.add(e.wer); wahr(beobachtungFalsch); break
      case 'verschwunden':
        wahr((e, n) => {
          if (e.name !== n.opfer || e.ort !== n.plaetze[n.opfer] || !nenntNur(e.text, [e.name], n) || !nurPlatz(e.text, e.ort)) return 'Opfer oder Platz stimmen nicht'
          if (n.schatten !== s || heute.wahl?.ziel !== n.opfer || !!heute.wahl?.verwischt !== n.verwischt) return 'die Nacht passt nicht zur Wahl des Schattens'
          if (!gleicheMenge(Object.entries(heute.platz).map(String), Object.entries(n.plaetze).map(String)) || !gleicheMenge(Object.keys(n.plaetze), l.lebende)) return 'die Nacht passt nicht zu den gewählten Plätzen'
          return gleicheMenge(heute.beobachter, l.lebende.filter((x) => x !== n.opfer)) ? null : 'nicht jede Figur außer dem Opfer hat etwas beobachtet'
        })
        pruefe(1, e.name !== s, `${wo}: der Schatten hat sich selbst geholt`)
        if (e.nacht === 1) {
          const menschen = new Set([...(p.menschen ?? []), ...(p.spieler ? [p.spieler] : [])])
          const andereWahl = l.lebende.filter((n) => n !== s && !menschen.has(n))
          pruefe(6, !menschen.has(e.name) || !andereWahl.length, `${wo}: ${e.name} ist ein Mensch, möglich waren ${andereWahl.join(', ')}`)
        }
        pruefe(2, l.lebende.includes(e.name), `${wo}: ${e.name} war nicht mehr im Raum`)
        l.lebende = l.lebende.filter((n) => n !== e.name); l.verschwunden.push(e.name)
        break
      case 'fund': if (e.typ === 'spur') heute.spuren += 1; wahr(fundFalsch); break
      case 'zettel': wahr((e, n) => (idx(e.ort) < 0 || e.ort === n.plaetze[n.schatten] || !e.text.includes(bei(e.ort)) || !nurPlatz(e.text, e.ort) ? 'der Zettel lügt' : null)); break
      case 'glocke': l.offen = true; break
      case 'stromausfall': l.dunkel = true; break
      case 'licht': {
        pruefe(7, l.dunkel, `${wo}: Licht ohne Stromausfall`)
        const danach = p.ereignisse[i + 1]
        pruefe(7, danach?.art === 'abstimmung' || (danach?.art === 'diskussion' && danach.runde === 2), `${wo}: das Licht kommt mitten in der dunklen Runde`)
        l.dunkel = false
        break
      }
      case 'diskussion':
        pruefe(1, !vorbei(), `${wo}: es wird geredet, obwohl die Partie entschieden ist`)
        if (e.runde === 1) pruefe(4, heute.spuren === 1, `${wo}: ${heute.spuren} Tintenspuren statt einer`)
        else pruefe(7, !l.dunkel, `${wo}: Runde ${e.runde} beginnt ohne Licht`)
        break
      case 'abstimmung':
        pruefe(1, !vorbei(), `${wo}: es wird abgestimmt, obwohl die Partie entschieden ist`)
        pruefe(7, !l.dunkel, `${wo}: Abstimmung ohne Licht`)
        break
      case 'sagt':
        if (l.dunkel) {
          const { text, sichtbar, ...rest } = e    // der Satz selbst ist frei, der Rest darf niemanden verraten
          pruefe(7, e.von === P.DUNKLE_STIMME && typeof e.dunkel === 'boolean' && !Object.values(rest).some((w) => p.namen.includes(w)), `${wo}: im Dunkeln steht ein echter Name`)
          pruefe(7, e.an == null, `${wo}: im Dunkeln wird jemand angesprochen`)
          pruefe(7, e.behauptet == null, `${wo}: im Dunkeln steht eine Behauptung`)
          const privat = p.ereignisse[i + 1]
          pruefe(7, privat?.art === 'im-dunkeln' && privat.sagt === e.nr && l.lebende.includes(privat.wer), `${wo}: der Sprecher ist nirgends vermerkt`)
          imDunkeln.push({ nacht: e.nacht, von: privat?.wer, text })
        } else pruefe(7, l.lebende.includes(e.von), `${wo}: ${e.von} spricht, obwohl es hell ist`)
        break
      case 'im-dunkeln': pruefe(7, l.dunkel, `${wo}: eine dunkle Stimme bei Licht`); break
      case 'untersucht':
        pruefe(5, !heute.untersucht.has(e.von), `${wo}: ${e.von} untersucht zum zweiten Mal an einem Tag`)
        heute.untersucht.add(e.von)
        untersucht[e.von] = (untersucht[e.von] ?? 0) + 1
        pruefe(5, untersucht[e.von] <= p.regeln.maxUntersuchungen, `${wo}: ${e.von} untersucht zum ${untersucht[e.von]}. Mal, erlaubt sind ${p.regeln.maxUntersuchungen}`)
        break
      case 'ergebnis':
        pruefe(5, heute.untersucht.has(e.wer), `${wo}: ein Ergebnis ohne Untersuchung`)
        heute.ergebnis[e.wer] = e
        wahr(ergebnisFalsch)
        break
      case 'beweis': {
        const eigenes = heute.ergebnis[e.von]
        pruefe(5, !!eigenes, `${wo}: ${e.von} zeigt vor, ohne heute ein Ergebnis zu haben`)
        pruefe(5, !heute.gezeigt.has(e.von), `${wo}: ${e.von} zeigt zum zweiten Mal vor`)
        heute.gezeigt.add(e.von)
        if (eigenes) pruefe(4, e.ort === eigenes.ort && e.text === eigenes.text, `${wo}: der Beweis weicht vom Ergebnis ab`)
        break
      }
      case 'eingesperrt':
        pruefe(4, e.rolle === p.rollen[e.name], `${wo}: falsche Rolle für ${e.name}`)
        pruefe(2, l.lebende.includes(e.name), `${wo}: ${e.name} war nicht mehr im Raum`)
        l.lebende = l.lebende.filter((n) => n !== e.name); l.keller.push(e.name)
        break
      case 'wahrheit':
        pruefe(4, gleich(e.rollen, p.rollen), `${wo}: die Rollen stimmen nicht`)
        pruefe(4, gleich(e.naechte, p.naechte), `${wo}: die Nächte stimmen nicht`)
        pruefe(4, gleich(e.imDunkeln, imDunkeln), `${wo}: die Stimmen im Dunkeln stimmen nicht`)
        break
    }
  })

  // 1: Sieger und Ende
  const enden = p.ereignisse.filter((e) => e.art === 'ende')
  pruefe(1, Object.values(p.rollen).filter((r) => r === SCHATTEN).length === 1, 'es gibt nicht genau einen Schatten')
  pruefe(1, p.phase === 'ende', `die Partie steht in Phase „${p.phase}“`)
  pruefe(1, p.nacht >= 1 && p.nacht <= maxNacht, `die Partie dauerte ${p.nacht} Nächte (höchstens ${maxNacht})`)
  pruefe(1, enden.length === 1 && enden[0].sieger === p.sieger && enden[0].schatten === s, 'das Ereignis „ende“ fehlt, ist doppelt oder nennt andere')
  const schluss = p.regeln.schlussNacht && p.nacht >= p.regeln.schlussNacht && p.ereignisse.some((e) => e.art === 'zettelwahl' && e.nacht === p.nacht)
  const sieger = !l.lebende.includes(s) ? 'schueler' : l.lebende.length <= 2 || schluss ? 'schatten' : null
  pruefe(1, sieger !== null && p.sieger === sieger, `Sieger ist „${p.sieger}“, nach Rollen und Lebenden wäre es „${sieger}“`)
  pruefe(1, enden[0]?.grund === (vorbei() ? undefined : 'schluss'), `das Ende nennt den Grund „${enden[0]?.grund}“`)

  // 2: Jede Figur an genau einem Ort, und zwar dort, wo die Ereignisse sie hingebracht haben
  pruefe(2, gleicheMenge([...p.lebende, ...p.keller, ...p.verschwunden], p.namen), 'eine Figur fehlt oder steht doppelt')
  for (const k of ['lebende', 'keller', 'verschwunden']) pruefe(2, gleicheMenge(p[k], l[k]), `${k}: ${p[k].join(', ') || 'niemand'}, nach den Ereignissen ${l[k].join(', ') || 'niemand'}`)

  // 5: Verwischen; 8: Schluss
  pruefe(5, verwischt.length <= 1 && p.naechte.filter((n) => n.verwischt).length <= 1, `die Spur wurde ${verwischt.length}-mal verwischt`)
  const ab = p.ereignisse.findIndex((e) => e.art === 'ende')
  pruefe(8, ab >= 0 && gleich(p.ereignisse.slice(ab + 1).map((e) => e.art), ['wahrheit']), 'nach dem Ende kommt nicht genau die Wahrheit')
  return funde
}

// --- Viele Partien --------------------------------------------------------------------------

// Was in den Partien vorkam. Damit zeigt der Test, dass das Chaos die seltenen Faelle auch trifft.
function zaehle(z, p) {
  const plus = (k, ja = true) => { z[k] = (z[k] ?? 0) + (ja ? 1 : 0) }
  const wahlen = p.ereignisse.filter((e) => e.art === 'zettelwahl')
  plus(`${p.namen.length} Figuren`)
  plus(`Sieg ${p.sieger}`)
  plus('Spur verwischt', p.naechte.some((n) => n.verwischt))
  plus('alle am selben Platz', p.naechte.some((n) => new Set(Object.values(n.plaetze)).size === 1))
  plus('alle enthalten sich', wahlen.some((e) => Object.values(e.stimmen).every((f) => f == null)))
  plus('Stromausfall', p.ereignisse.some((e) => e.art === 'stromausfall'))
  plus('offene Abstimmung', p.ereignisse.some((e) => e.art === 'glocke'))
  plus('Beweis vorgezeigt', p.ereignisse.some((e) => e.art === 'beweis'))
  plus('Stichwahl', p.ereignisse.some((e) => e.stichwahl))
  plus('Los entscheidet', p.ereignisse.some((e) => e.los))
  plus('Schlussnacht', p.ereignisse.some((e) => e.grund === 'schluss'))
  plus('Petze fragt', p.ereignisse.some((e) => e.art === 'petze-prueft'))
  plus('Mensch geht in Nacht 1', [p.spieler, ...p.menschen].includes(p.naechte[0].opfer))
}

// Liefert { partien, zaehler, funde: [{ startwert, figuren, regeln, nr, text }] }; nr 0 = die Partie ist abgestuerzt.
export async function chaosLauf(anzahl, startwert = 1, { pruefer = pruefePartie } = {}) {
  const zaehler = {}, funde = []
  for (let w = startwert; w < startwert + anzahl; w++) {
    let liste
    try { const p = await spieleChaos(w); zaehle(zaehler, p); liste = pruefer(p) } catch (f) { liste = [{ nr: 0, text: f.message }] }
    if (!liste.length) continue
    const { namen, regeln } = aufstellung(w)
    for (const f of liste) funde.push({ startwert: w, figuren: namen.length, regeln: abweichungen(regeln), ...f })
  }
  return { partien: anzahl, zaehler, funde }
}

export function fundZeile(f) {
  return `Startwert ${f.startwert}, ${f.figuren} Figuren, Regeln ${JSON.stringify(f.regeln)}, Eigenschaft ${f.nr} (${EIGENSCHAFTEN[f.nr] ?? 'Absturz'}): ${f.text}  ->  npm run chaos -- 1 ${f.startwert}`
}

const ZEIGE = 20   // so viele Funde druckt der Aufruf hoechstens

async function hauptprogramm(argumente) {
  const [anzahl, startwert] = [argumente[0] ?? 5000, argumente[1] ?? 1].map(Number)
  if (argumente.length > 2 || !Number.isInteger(anzahl) || anzahl < 1 || anzahl > 1e6 || !Number.isInteger(startwert) || startwert < 0 || startwert + anzahl > 2 ** 32) {
    console.error('Aufruf: npm run chaos -- [anzahl 1 bis 1000000] [startwert ab 0]')
    process.exitCode = 2
    return
  }
  const lauf = await chaosLauf(anzahl, startwert)
  console.log(`${anzahl} Chaos-Partien (Startwert ${startwert})`)
  for (const [k, n] of Object.entries(lauf.zaehler).sort(([a], [b]) => a.localeCompare(b, 'de'))) console.log(`  ${k}: ${n}`)
  if (!lauf.funde.length) { console.log('Keine Spielregel verletzt.'); return }
  console.log(`${lauf.funde.length} Verletzungen in ${new Set(lauf.funde.map((f) => f.startwert)).size} Partien:`)
  for (const f of lauf.funde.slice(0, ZEIGE)) console.log(`  ${fundZeile(f)}`)
  if (lauf.funde.length > ZEIGE) console.log(`  … und ${lauf.funde.length - ZEIGE} weitere`)
  process.exitCode = 1
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await hauptprogramm(process.argv.slice(2))
