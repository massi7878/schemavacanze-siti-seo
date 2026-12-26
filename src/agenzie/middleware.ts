// Solo siti delle agenzie: riconosce l'agenzia dall'indirizzo (lo scrive nginx in X-Azienda-Host) e disegna la pagina con i suoi dati.
// L'indirizzo e' <nome>.travelgo.digital oppure il dominio dell'agenzia. Con il dominio collegato il sito sta li' e l'altro rimanda;
// gestionale e pagine dei clienti restano sempre su <nome>.travelgo.digital.
import { defineMiddleware } from 'astro:middleware'
import { GRAFICHE, con, type Agenzia, type Grafica } from '../lib/sito'

type Letto = {
  slug: string; nome: string; acceso: boolean; catalogo: boolean; titolo: string | null; sottotitolo: string | null; descrizione: string | null; pixel: string | null
  grafica?: Grafica; dominio?: string | null; secondo?: boolean
}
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

const testo = (corpo: string, status: number) => new Response(corpo, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
const vai = (dove: string, status = 302) => new Response(null, { status, headers: { Location: dove, 'Cache-Control': status === 301 ? 'max-age=600' : 'no-store' } })
const eGrafica = (v: string | null | undefined): v is Grafica => GRAFICHE.includes(v as Grafica)

export const onRequest = defineMiddleware(async (ctx, next) => {
  const host = (ctx.request.headers.get('x-azienda-host') ?? '').toLowerCase()
  const { pathname, search, searchParams } = ctx.url
  const prova = pathname === '/.well-known/travelgo' // chi sei? Lo chiedono Caddy, prima di fare un certificato, e Admin per vedere se il dominio e' collegato
  if (prova) memoria.delete(host)
  const dati = /^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(host) && host.length <= 253 ? await leggi(host) : null
  if (!dati) return testo('Sito non trovato.', 404)
  if (prova) return testo(`travelgo ${dati.slug}`, 200)

  const suo = `${dati.slug}.travelgo.digital`
  const casa = host === suo ? '' : `https://${suo}` // dal dominio il gestionale e le pagine dei clienti sono altrove
  // sito spento, o vecchi indirizzi del gestionale: si va al gestionale, che sta su /admin
  if (!dati.acceso || /^\/(login|reset-password)\/?$/.test(pathname)) return vai(`${casa}${/^\/admin(\/|$)/.test(pathname) ? '' : '/admin'}${pathname}${search}`)
  if (casa && /^\/(admin|c|viaggio|programma|idea|confronto|recap|richiedi-preventivo|disiscriviti)(\/|$)/.test(pathname)) return vai(`${casa}${pathname}${search}`)
  if (dati.dominio && host !== dati.dominio) return vai(`https://${dati.dominio}${pathname}${search}`, 301)

  // ?grafica=vivace fa vedere il sito con un'altra grafica solo a chi apre il link, finche' non preme «Esci»
  if (searchParams.has('grafica')) {
    const scelta = searchParams.get('grafica')
    if (eGrafica(scelta)) ctx.cookies.set('grafica_prova', scelta, { path: '/', sameSite: 'lax', httpOnly: true })
    else ctx.cookies.delete('grafica_prova', { path: '/' })
    searchParams.delete('grafica')
    const r = vai(`${pathname}${searchParams.size ? `?${searchParams}` : ''}`)
    for (const c of ctx.cookies.headers()) r.headers.append('Set-Cookie', c)
    return r
  }
  const anteprima = ctx.cookies.get('grafica_prova')?.value

  const a: Agenzia = {
    ...dati, host, chiave: `${host}|${dati.catalogo}`, base: new URL(`https://${dati.dominio ?? host}`),
    grafica: eGrafica(anteprima) ? anteprima : (dati.grafica ?? 'classica'), anteprima: eGrafica(anteprima),
    pixel: dati.secondo ? null : dati.pixel, // un secondo sito non conta le visite due volte
  }
  return con(a, async () => {
    const r = await next()
    // la pagina si finisce di disegnare qui dentro, finche' si sa di chi e'
    const headers = new Headers(r.headers)
    if (!headers.get('Content-Type')?.startsWith('image/')) headers.set('Cache-Control', 'no-cache') // le modifiche fatte nel gestionale si vedono subito
    if (dati.secondo || a.anteprima) headers.set('X-Robots-Tag', 'noindex') // l'agenzia ha gia' un altro sito principale: niente doppioni su Google
    return new Response(r.body ? await r.arrayBuffer() : null, { status: r.status, headers })
  })
})
