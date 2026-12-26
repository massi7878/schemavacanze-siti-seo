// @ts-check
import { rm } from 'node:fs/promises'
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
const hotellando = defineConfig({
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

// Siti delle agenzie (<nome>.travelgo.digital): stesso codice, pagine disegnate a ogni visita con i dati dell'agenzia
// dell'indirizzo. Gira sul server di Travelgo: vedi src/lib/sito.ts e "npm run build:agenzie".
const agenzie = async () => defineConfig({
  output: 'server',
  adapter: (await import('@astrojs/node')).default({ mode: 'standalone' }),
  outDir: './dist-agenzie',
  cacheDir: './node_modules/.astro-agenzie',
  // un pacchetto unico: sul server non servono altri file
  vite: { ssr: { noExternal: true } },
  integrations: [
    {
      name: 'siti-agenzie',
      hooks: {
        'astro:config:setup': ({ addMiddleware }) => addMiddleware({ entrypoint: new URL('./src/agenzie/middleware.ts', import.meta.url), order: 'pre' }),
        // logo, icona e verifiche di hotellando.it non sono di queste agenzie
        'astro:build:done': async ({ dir }) => {
          for (const f of ['brand', 'favicon.ico', 'favicon.svg', 'tiktokVhSzQnVNM4pZU5aWvPgyaPiYh9PVbG9q.txt']) await rm(new URL(f, dir), { recursive: true, force: true })
        },
      },
    },
  ],
})

// "astro build --mode agenzie": il browser chiama il motore sullo stesso indirizzo del sito ("/." = la radice)
const perAgenzie = process.argv.includes('agenzie')
if (perAgenzie) Object.assign(process.env, { PUBLIC_SITO: 'agenzie', PUBLIC_SUPABASE_URL: '/.' })

export default perAgenzie ? await agenzie() : hotellando
