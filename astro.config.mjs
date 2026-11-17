// @ts-check
import { defineConfig } from 'astro/config'
import vercel from '@astrojs/vercel'

// Sito statico (strutture, destinazioni, sezioni) con l'adattatore Vercel solo per le pagine
// delle OFFERTE, generate al momento della richiesta (prerender = false) e tenute in cache dalla
// rete di Vercel: un'offerta salvata nel gestionale compare entro pochi istanti, senza
// ripubblicare tutto il sito (un build completo richiede minuti).
//
// Ottimizzazione foto (Vercel Image Optimization): usata a mano, solo per la foto di apertura delle
// strutture e per le schede (vedi src/lib/immagini.ts). Poche larghezze e cache lunga (31 giorni)
// per contenere la quota. I domini elencati sono quelli da cui arrivano le foto.
// https://astro.build/config
export default defineConfig({
  output: 'static',
  adapter: vercel({
    imagesConfig: {
      sizes: [640, 828, 1200],
      domains: ['media.travelgo.digital', 'www.schemavacanze.it', 'mondomaldive.it', 'nhyuwhhdceiluxgxxbmv.supabase.co'],
      formats: ['image/webp'],
      minimumCacheTTL: 2678400,
    },
  }),
  site: 'https://hotellando.it',
})
