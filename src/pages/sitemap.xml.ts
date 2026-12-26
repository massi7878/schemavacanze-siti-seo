import type { APIRoute } from 'astro'
import { getStruttureSitemap, getDestinazioniPerCategoria, getTipologieStruttura } from '../lib/queries'
import { getOffertePubbliche } from '../lib/offerte'
import { getToursPubblici } from '../lib/tour'
import { MIN_TOUR_INDICIZZATI, getPaesiTour } from '../lib/tourPaesi'
import { sito } from '../lib/sito'

// Generata a ogni richiesta (con cache CDN di un'ora): le offerte nuove entrano subito, quelle scadute escono.
export const prerender = false

// La sitemap deve elencare tutte le pagine "hub" (destinazioni, sezioni,
// tipologie, offerte), non solo le schede struttura: sono le pagine che
// raccolgono e collegano le strutture, quelle che un motore di ricerca deve
// trovare per prime per poi scoprire tutto il resto.
export const GET: APIRoute = async () => {
  const [strutture, categorie, tipologie, offerte, tour, paesiTour] = await Promise.all([
    getStruttureSitemap(),
    getDestinazioniPerCategoria(),
    getTipologieStruttura(),
    getOffertePubbliche(),
    getToursPubblici(),
    getPaesiTour(),
  ])
  const base = sito().toString().replace(/\/$/, '')

  const urls = [
    { loc: `${base}/`, lastmod: null },
    ...(offerte.length > 0 ? [{ loc: `${base}/offerte/`, lastmod: null }] : []),
    ...offerte.map(o => ({ loc: `${base}/offerte/${o.slug}/`, lastmod: null })),
    { loc: `${base}/strutture/`, lastmod: null },
    { loc: `${base}/destinazioni/`, lastmod: null },
    { loc: `${base}/privacy/`, lastmod: null },
    { loc: `${base}/eliminazione-dati/`, lastmod: null },
    ...(tour.length > 0 ? [{ loc: `${base}/tour/`, lastmod: null }] : []),
    ...(tour.some(t => t.guida_italiano && t.guida_italiano !== 'no') ? [{ loc: `${base}/tour/guida-in-italiano/`, lastmod: null }] : []),
    ...paesiTour.filter(p => p.tour.length >= MIN_TOUR_INDICIZZATI).map(p => ({ loc: `${base}/tour/${p.slug}/`, lastmod: null })),
    ...tour.map(t => ({ loc: `${base}/tour/${t.slug}/`, lastmod: null })),
    ...categorie.map(c => ({ loc: `${base}/categoria/${c.slug}/`, lastmod: null })),
    ...categorie.flatMap(c => c.destinazioni.map(d => ({ loc: `${base}/destinazioni/${d.slug}/`, lastmod: null }))),
    ...tipologie.map(t => ({ loc: `${base}/strutture/${t.slug}/`, lastmod: null })),
    ...strutture.map(s => ({
      loc: `${base}/struttura/${s.slug}/`,
      lastmod: s.data_aggiornamento_contenuti ?? s.updated_at ?? null,
    })),
  ]

  const corpo = urls
    .map(u => `  <url>\n    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}\n  </url>`)
    .join('\n')

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${corpo}\n</urlset>\n`

  return new Response(xml, { headers: { 'Content-Type': 'application/xml', 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400' } })
}
