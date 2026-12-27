// Kurz-Tutorial fuer die erste Partie: ein Hinweis je Ereignisart bzw. je Eingabe, jeweils nur einmal.
// Rein (kein DOM, kein node:), damit Browser (public/app.js), Demo und Tests dieselbe Liste nutzen.
// Die Hinweise sind feste Saetze: Sie nennen keine Namen und verraten keine Rollen anderer.

// Fester Startwert der Uebungspartie (6 mitgelieferte Figuren + du, Standardregeln): Du bist Schueler,
// in Nacht 1 gibt es eine Tintenspur mit Richtung, Kreidestaub und Zeugen, und du siehst an jedem
// Platz jemanden. test/tutorial.test.mjs prueft das fuer alle vier Plaetze nach.
export const UEBUNG_STARTWERT = 3

// Schluessel -> Hinweis. Schluessel sind Ereignisarten ('nacht'), Fundtypen ('fund:spur') oder
// Eingaben ('warte:nacht'). Reihenfolge = ungefaehr die Reihenfolge, in der sie im Spiel auftauchen.
export const HINWEISE = {
  'start': 'Übung: Hier lernst du das Spiel in einer Partie mit Skript-Figuren. Das kostet nichts. Die Tipps erscheinen je einmal und lassen sich oben bei „Tipps“ abschalten.',
  'rolle': 'Deine Rolle steht rechts unten unter der Spurentafel. Nur du kennst sie. Die anderen kennen nur ihre eigene.',
  'warte:sagen-pflicht': 'Am Abend sagt jeder einen Satz. Du kannst einfach Hallo sagen oder schon jemanden ansprechen („zu …“).',
  'nacht': 'Nachts stellt sich jeder an einen von vier Plätzen: Tür, Tafel, Pulte, Fenster (von links nach rechts). Wo du stehst, bestimmt, was du mitbekommst.',
  'warte:nacht': 'Wähle einen Platz. Jeder Platz sieht etwas anderes: Die Tür hört Schritte, die Tafel merkt Durchgänge, die Pulte sehen die Nachbarn, das Fenster zeigt im Mondlicht alle dort.',
  'beobachtung': 'Das hast nur du gesehen. Es landet rechts unter „Was ich weiß“ und im Raumplan. Die anderen wissen es erst, wenn du es sagst.',
  'verschwunden': 'Der Schatten hat jemanden geholt. Am Platz des Opfers bleiben meist Spuren: Sie verraten, aus welcher Richtung der Schatten kam.',
  'fund:spur': 'Das ist die Tintenspur: Sie zeigt die Seite, von der der Schatten kam, nicht seinen Platz. „Von der Fensterseite“ heißt: Er stand irgendwo rechts vom Opfer. Ist sie verschmiert, fehlt die Richtung.',
  'fund:staub': 'Kreidestaub zeigt einen Platz, durch den der Schatten nur durchgegangen ist. Sein eigener Platz liegt weiter weg.',
  'fund:notiz': 'Eine letzte Notiz des Opfers: Sie nennt die Seite, von der der Schatten kam (oder „direkt neben mir“). Sie stimmt, ist aber nur ein halber Satz.',
  'zettel': 'Ein Zettel unter der Tür nennt einen Platz, an dem der Schatten nicht stand. Wer dort war, ist entlastet.',
  'hausmeister': 'Der Hausmeister kommt: Heute gibt es nur eine Gesprächsrunde. Sag gleich, was du weißt.',
  'glocke': 'Die Glocke: Heute wird offen abgestimmt. Jeder sieht sofort, wer für wen stimmt.',
  'stromausfall': 'Stromausfall: In der ersten Gesprächsrunde siehst du nicht, wer spricht, und die anderen sehen es bei dir auch nicht. Erst am Ende unter „Die Wahrheit“ steht, wer was gesagt hat.',
  'diskussion': 'Jetzt redet ihr. Jeder sagt, wo er stand. Rechts unter „Was jeder behauptet“ siehst du, ob das zu dem passt, was du sicher weißt: ✓ stimmt, ⚠ Widerspruch.',
  'warte:sagen': 'Sag, wo du standest und was du gesehen hast. Mit „zu …“ sprichst du jemanden direkt an. Schweigen geht auch, macht aber verdächtig.',
  'warte:untersuchen': 'Einmal am Tag (höchstens dreimal pro Partie) darfst du einen Platz oder das Klassenbuch untersuchen. Alle sehen, was du dir ansiehst, aber nur du das Ergebnis.',
  'warte:zeigen': 'Vorgezeigt gilt dein Ergebnis als bewiesen, weil das Spiel es prüft. Behältst du es, musst du den anderen glauben machen, was du gesehen hast.',
  'beweis': 'Ein Beweis wurde vorgezeigt. Er ist vom Spiel geprüft und stimmt immer. Was jemand nur sagt, kann gelogen sein.',
  'warte:stimme': 'Wähle, wer in den Keller soll. Wer einen Platz behauptet, der nicht zu Spuren oder Beobachtungen passt, ist verdächtig. „niemand“ ist erlaubt.',
  'zettelwahl': 'Die Zettel sind aufgedeckt. Merk dir, wer für wen gestimmt hat. Wer immer mit der Mehrheit gegen Unschuldige stimmt, fällt irgendwann auf.',
  'eingesperrt': 'Wer im Keller sitzt, spielt nicht mehr mit. Seine Rolle wird aufgedeckt.',
  'ende': 'Die Partie ist vorbei. Unter „Die Wahrheit“ siehst du alle Rollen und wer jede Nacht wo stand. Jetzt kannst du eine echte Partie starten.',
}

const gibt = (k) => typeof k === 'string' && Object.hasOwn(HINWEISE, k)

// Welcher Hinweis gehoert zu diesem Ereignis aus Sicht von `ich`? -> Schluessel oder null.
// Private Dinge anderer (Beobachtungen, die Rolle einer anderen Figur) bekommen keinen Hinweis.
export function hinweisSchluessel(e, ich = null) {
  if (!e || typeof e.art !== 'string') return null
  if (e.art === 'rolle') return ich && e.name === ich ? 'rolle' : null
  if (e.art === 'beobachtung') return ich && e.wer === ich ? 'beobachtung' : null
  if (e.art === 'fund') return gibt(`fund:${e.typ}`) ? `fund:${e.typ}` : null
  return gibt(e.art) ? e.art : null
}

// Welcher Hinweis gehoert zu dieser offenen Eingabe (status.warte)? -> Schluessel oder null.
export function warteSchluessel(w) {
  if (!w || typeof w.art !== 'string') return null
  if (w.art === 'sagen' && w.dunkel) return null   // im Stromausfall gibt es kein „zu …“; der Tipp kommt in der naechsten Runde
  if (w.art === 'sagen') return w.pflicht ? 'warte:sagen-pflicht' : 'warte:sagen'
  return gibt(`warte:${w.art}`) ? `warte:${w.art}` : null
}

// Kleiner Zustand: welche Hinweise schon gezeigt wurden. `gesehen` ist eine Liste von Schluesseln
// (so steht sie in localStorage). naechster(schluessel) liefert den Text genau einmal, sonst null.
export function tutorial(gesehen = []) {
  const schon = new Set(Array.isArray(gesehen) ? gesehen.filter(gibt) : [])
  return {
    naechster(schluessel) {
      if (!gibt(schluessel) || schon.has(schluessel)) return null
      schon.add(schluessel)
      return HINWEISE[schluessel]
    },
    gesehen: () => [...schon],
  }
}
