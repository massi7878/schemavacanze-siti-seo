// Un solo codice, due siti (Fase 5 bis del gestionale, 26/12/2026):
//  - hotellando.it: statico su Vercel, come sempre;
//  - i siti delle agenzie (<nome>.travelgo.digital): lo stesso programma acceso su un server (npm run build:agenzie). L'agenzia la dice
//    l'indirizzo della visita: per ogni richiesta il middleware (src/agenzie/middleware.ts) mette qui i suoi dati.
// REGOLA: nelle pagine non si scrive mai il nome, il logo o l'indirizzo di un'agenzia: si prendono da qui.
export const AGENZIE = import.meta.env.PUBLIC_SITO === 'agenzie'

/** Le grafiche dei siti delle agenzie: "classica" e' quella di hotellando.it, le altre stanno in src/styles/grafiche/<nome>.css.
 *  Lo stesso elenco e' nel gestionale: colonna sito_impostazioni.grafica e pagina «Il tuo sito». */
export const GRAFICHE = ['classica', 'rivista', 'vivace'] as const
export type Grafica = (typeof GRAFICHE)[number]

export interface Agenzia {
  /** <slug>.travelgo.digital o il dominio dell'agenzia: dice al database di chi sono i dati */
  host: string
  chiave: string
  base: URL
  nome: string
  /** mostra anche strutture e tour del catalogo di Travelgo (mai offerte ne' contenuti social) */
  catalogo: boolean
  titolo: string | null
  sottotitolo: string | null
  descrizione: string | null
  pixel: string | null
  grafica: Grafica
  /** la grafica e' quella di un'anteprima (?grafica=...), non quella scelta dall'agenzia */
  anteprima: boolean
}

const HOTELLANDO = new URL('https://hotellando.it')
const contesto: { run<T>(a: Agenzia, f: () => T): T; getStore(): Agenzia | undefined } | null = AGENZIE
  ? new ((globalThis as any).process.getBuiltinModule('node:async_hooks').AsyncLocalStorage)()
  : null

/** L'agenzia della visita in corso; null su hotellando.it. */
export function agenzia(): Agenzia | null {
  if (!contesto) return null
  const a = contesto.getStore()
  if (!a) throw new Error('Pagina senza agenzia: fermata.')
  return a
}
export const con = <T>(a: Agenzia, f: () => T): T => contesto!.run(a, f)

export const sito = () => agenzia()?.base ?? HOTELLANDO
export const nomeSito = () => agenzia()?.nome ?? 'Hotellando'
/** Le letture tenute in memoria sono di una agenzia sola: ogni memoria usa questa chiave. */
export const chiaveMemoria = () => agenzia()?.chiave ?? ''

// ---------- catalogo di Travelgo: uno spazio a parte del database, letto come se fosse un'altra agenzia
export const URL_CATALOGO = '/catalogo-travelgo'
export const conCatalogo = () => agenzia()?.catalogo ?? false
export const nelCatalogo = <T>(f: () => Promise<T>): Promise<T> =>
  con({ ...agenzia()!, host: 'catalogo.travelgo.digital', chiave: 'catalogo', catalogo: false }, f)
/** Righe dell'agenzia e, se il catalogo e' acceso, quelle di Travelgo con un indirizzo (slug) che l'agenzia non ha gia'. */
export async function ancheCatalogo<T extends { slug: string | null }>(leggi: () => Promise<T[]>): Promise<T[]> {
  if (!conCatalogo()) return leggi()
  const [mie, sue] = await Promise.all([leggi(), nelCatalogo(leggi)])
  const presi = new Set(mie.map(r => r.slug))
  return [...mie, ...sue.filter(r => !presi.has(r.slug))]
}
