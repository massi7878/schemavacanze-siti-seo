// Solo siti delle agenzie: riconosce l'agenzia dall'indirizzo (lo scrive nginx in X-Azienda-Host) e disegna la pagina con i suoi dati.
import { defineMiddleware } from 'astro:middleware'
import { con, type Agenzia } from '../lib/sito'

type Letto = { slug: string; nome: string; acceso: boolean; catalogo: boolean; titolo: string | null; sottotitolo: string | null; descrizione: string | null; pixel: string | null }
const memoria = new Map<string, { quando: number; dati: Promise<Letto | null> }>()

function leggi(host: string) {
  const nota = memoria.get(host)
  if (nota && Date.now() - nota.quando < 30_000) return nota.dati
  if (memoria.size > 500) memoria.clear() // indirizzi inventati
  const chiave = import.meta.env.PUBLIC_SUPABASE_ANON_KEY
  const dati = fetch(`${process.env.MOTORE_URL}/rest/v1/rpc/sito_pubblico`, {
    method: 'POST',
    headers: { apikey: chiave, Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json', 'X-Azienda-Host': host },
    body: '{}',
  }).then(r => (r.ok ? r.json() : Promise.reject(new Error(`sito_pubblico: ${r.status}`))))
  dati.catch(() => memoria.delete(host))
  memoria.set(host, { quando: Date.now(), dati })
  return dati
}

export const onRequest = defineMiddleware(async (ctx, next) => {
  const host = (ctx.request.headers.get('x-azienda-host') ?? '').toLowerCase()
  const dati = /^[a-z0-9-]+\.travelgo\.digital$/.test(host) ? await leggi(host) : null
  if (!dati) return new Response('Sito non trovato.', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  // sito spento, o vecchi indirizzi del gestionale: si va al gestionale, che sta su /admin
  const { pathname, search } = ctx.url
  if (!dati.acceso || /^\/(login|reset-password)\/?$/.test(pathname))
    return new Response(null, { status: 302, headers: { Location: `/admin${pathname}${search}`, 'Cache-Control': 'no-store' } })
  const a: Agenzia = { ...dati, host, chiave: `${host}|${dati.catalogo}`, base: new URL(`https://${host}`) }
  return con(a, async () => {
    const r = await next()
    // la pagina si finisce di disegnare qui dentro, finche' si sa di chi e'
    const headers = new Headers(r.headers)
    if (!headers.get('Content-Type')?.startsWith('image/')) headers.set('Cache-Control', 'no-cache') // le modifiche fatte nel gestionale si vedono subito
    return new Response(r.body ? await r.arrayBuffer() : null, { status: r.status, headers })
  })
})
