// Testo di un'offerta scritto nel gestionale con pochi segni semplici:
//   "## Titolo"       su una riga a se' apre un blocco del programma (es. "## Crociera · 4 notti")
//   "- voce"          righe che iniziano con "- " formano un elenco (es. un giorno per riga)
//   "Etichetta — testo" dentro una voce dell'elenco: l'etichetta (es. "1° giorno") esce in evidenza
//   "**Luxor**"       evidenzia una localita' (grassetto, azzurro del marchio)
// Tutto il resto e' testo normale: righe vuote = nuovo paragrafo. Senza questi segni il testo si legge come prima.

export type Elemento = { lista: false; testo: string } | { lista: true; voci: string[] }

export interface BloccoProgramma {
  titolo: string
  elementi: Elemento[]
}

export interface TestoOfferta {
  intro: Elemento[]
  blocchi: BloccoProgramma[]
}

export function leggiTestoOfferta(testo: string | null | undefined): TestoOfferta {
  const risultato: TestoOfferta = { intro: [], blocchi: [] }
  if (!testo) return risultato

  let blocco: BloccoProgramma | null = null
  let paragrafo: string[] = []
  let voci: string[] = []
  const destinazione = () => (blocco ? blocco.elementi : risultato.intro)
  const chiudiParagrafo = () => {
    const p = paragrafo.join(' ').trim()
    paragrafo = []
    if (p) destinazione().push({ lista: false, testo: p })
  }
  const chiudiLista = () => {
    if (voci.length > 0) destinazione().push({ lista: true, voci })
    voci = []
  }

  for (const riga of testo.replace(/\r\n/g, '\n').split('\n')) {
    const titolo = riga.match(/^\s*##\s+(.+?)\s*$/)
    const voce = riga.match(/^\s*[-•]\s+(.+?)\s*$/)
    if (titolo) {
      chiudiParagrafo()
      chiudiLista()
      blocco = { titolo: titolo[1], elementi: [] }
      risultato.blocchi.push(blocco)
    } else if (voce) {
      chiudiParagrafo()
      voci.push(voce[1])
    } else if (riga.trim() === '') {
      chiudiParagrafo()
      chiudiLista()
    } else {
      chiudiLista()
      paragrafo.push(riga.trim())
    }
  }
  chiudiParagrafo()
  chiudiLista()
  return risultato
}

const ESCAPE: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** HTML sicuro di un paragrafo: il testo e' protetto, poi **cosi'** diventa una localita' evidenziata. */
export function paragrafoHtml(p: string): string {
  const sicuro = p.replace(/[&<>"']/g, c => ESCAPE[c])
  return sicuro.replace(/\*\*(.+?)\*\*/g, '<strong class="localita">$1</strong>')
}

/** HTML di una voce d'elenco: "Etichetta — testo" mette l'etichetta in evidenza. */
export function voceHtml(v: string): string {
  const m = v.match(/^(.{1,40}?)\s+—\s+(.+)$/)
  if (!m) return paragrafoHtml(v)
  return `<span class="voce__etichetta">${paragrafoHtml(m[1])}</span> ${paragrafoHtml(m[2])}`
}

/** Testo semplice, senza i segni del programma (##, **, "- "): per meta description e dati per Google. */
export function testoSemplice(testo: string | null | undefined): string | null {
  if (!testo) return null
  const pulito = testo
    .replace(/\r\n/g, '\n')
    .replace(/^\s*##\s+(.+?)\s*$/gm, '$1.')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim()
  return pulito || null
}
