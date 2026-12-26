import { AGENZIE } from './sito'

// Ottimizzazione foto con Vercel Image Optimization, usata SOLO per la foto di apertura
// delle strutture e per le schede (strutture, offerte, tour). Le altre foto restano
// com'erano. Poche larghezze fisse (vedi astro.config.mjs) per contenere il numero di
// trasformazioni: ogni foto diversa + larghezza diversa conta una volta al mese.
//
// In sviluppo (`astro dev`) l'endpoint /_vercel/image non esiste: si usa l'indirizzo originale.

export const LARGHEZZE_FOTO = { scheda: 640, apertura: 828, aperturaGrande: 1200 } as const

const DOMINI_AMMESSI = new Set([
  'media.travelgo.digital',
  'www.schemavacanze.it',
  'mondomaldive.it',
  'nhyuwhhdceiluxgxxbmv.supabase.co',
])

export function fotoOttimizzata(url: string | null | undefined, larghezza: number): string | undefined {
  if (!url) return undefined
  if (import.meta.env.DEV || AGENZIE) return url
  try {
    if (!DOMINI_AMMESSI.has(new URL(url).hostname)) return url
  } catch {
    return url
  }
  return `/_vercel/image?url=${encodeURIComponent(url)}&w=${larghezza}&q=75`
}

/** srcset per la foto di apertura: due larghezze (schermo normale e ad alta densita'). */
export function srcsetApertura(url: string | null | undefined): string | undefined {
  const piccola = fotoOttimizzata(url, LARGHEZZE_FOTO.apertura)
  const grande = fotoOttimizzata(url, LARGHEZZE_FOTO.aperturaGrande)
  if (!piccola || !grande || piccola === url) return undefined
  return `${piccola} ${LARGHEZZE_FOTO.apertura}w, ${grande} ${LARGHEZZE_FOTO.aperturaGrande}w`
}
