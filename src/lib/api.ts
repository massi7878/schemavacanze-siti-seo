// Letture fatte dal browser. Sui siti delle agenzie con il catalogo acceso (<html data-catalogo>) la stessa domanda va anche al
// catalogo di Travelgo e le righe si sommano; su hotellando.it e' una chiamata sola, come sempre.
export const basi = (url: string) => [url, document.documentElement.dataset.catalogo].filter((b): b is string => Boolean(b))

export async function rpc<T>(url: string, chiave: string, nome: string, corpo: unknown): Promise<T[]> {
  return Promise.all(
    basi(url).map(async base => {
      const r = await fetch(`${base}/rest/v1/rpc/${nome}`, {
        method: 'POST',
        headers: { apikey: chiave, Authorization: `Bearer ${chiave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      })
      if (!r.ok) throw new Error(String(r.status))
      return (await r.json()) as T
    })
  )
}
