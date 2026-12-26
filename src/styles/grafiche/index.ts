// Le grafiche dei siti delle agenzie oltre a "classica" (global.css e gli stili dei componenti). Ogni file cambia solo l'aspetto delle
// stesse pagine, e parte sempre dai colori e dal logo dell'agenzia: mai un colore di marca scritto qui.
import type { Grafica } from '../../lib/sito'
import rivista from './rivista.css?raw'
import vivace from './vivace.css?raw'

const STILI: Partial<Record<Grafica, { css: string; caratteri: string }>> = {
  rivista: { css: rivista, caratteri: 'https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Young+Serif&display=swap' },
  vivace: { css: vivace, caratteri: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400;12..96,600;12..96,700;12..96,800&display=swap' },
}

type Rgb = number[]
const misto = (a: Rgb, b: Rgb, quanto: number) => a.map((v, i) => v * quanto + b[i] * (1 - quanto))
const luce = (c: Rgb) => c.map(v => v / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
const scrivi = (c: Rgb) => `rgb(${c.map(Math.round).join(' ')})`

/** --forte e --secondo = i due colori dell'agenzia, scuriti quanto basta perche' il bianco sopra si legga sempre; --fascia e --su-fascia = colore pieno e colore delle scritte sopra; --velo-1/2/3 = lo stesso colore appena accennato.
 *  Si calcolano qui e non nel CSS, cosi' vanno anche sui telefoni vecchi. */
function colori(primario: string | null | undefined, secondario: string | null | undefined) {
  const leggi = (c: string | null | undefined) => { const e = /^#([0-9a-f]{6})$/i.exec(c ?? '')?.[1]; return e && [0, 2, 4].map(i => parseInt(e.slice(i, i + 2), 16)) }
  const scuro = (c: Rgb, quanto: number) => { while (1.05 / (luce(c) + 0.05) < quanto) c = misto(c, [0, 0, 0], 0.95); return c }
  const base = leggi(primario) || [31, 95, 139]
  const forte = scuro(base, 6), secondo = scuro(leggi(secondario) || forte, 4.6)
  const chiaro = luce(base) > 0.35 // un giallo scurito diventa marrone: resta com'e', con le scritte nere
  const velo = (n: number) => scrivi(misto(base, [255, 255, 255], n))
  return `--fascia:${scrivi(chiaro ? base : forte)};--su-fascia:${chiaro ? '#000' : '#fff'};--forte:${scrivi(forte)};--secondo:${scrivi(secondo)};--velo-1:${velo(0.09)};--velo-2:${velo(0.14)};--velo-3:${velo(0.26)}`
}

export function graficaDi(nome: Grafica | undefined, primario: string | null | undefined, secondario: string | null | undefined) {
  const s = nome && STILI[nome]
  return s ? { nome, caratteri: s.caratteri, css: `html[data-grafica]{${colori(primario, secondario)}}${s.css}` } : null
}
