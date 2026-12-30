import { supabase } from './supabase'
import { nomeRegioneNormalizzato, slugifica } from './formato'
import { AGENZIE, ancheCatalogo, chiaveMemoria, conCatalogo, nelCatalogo } from './sito'

// Nessun dato qui viene inventato: ogni campo che manca nel database resta
// null/vuoto e la pagina omette semplicemente quella sezione, invece di
// riempirla con un valore finto.

// Astro genera ogni pagina statica eseguendo da capo tutto il suo albero di
// componenti (Header/Footer inclusi): senza cache, dati identici per
// l'intero sito (azienda, tipologie, destinazioni, offerte, copertine)
// venivano ri-interrogati su Supabase centinaia di volte per build (una
// volta per pagina, spesso due: Header e Footer chiamano le stesse funzioni
// indipendentemente). memoize() esegue la query una sola volta per build e
// riusa il risultato per tutte le chiamate successive: e' un processo
// Node.js a vita breve (dura solo la build), quindi non serve invalidare
// la cache, si ricrea da zero al prossimo `astro build`.
// Siti delle agenzie: una memoria per agenzia (chiaveMemoria), mai in comune.
function memoize<T>(fn: () => Promise<T>): () => Promise<T> {
  const memorie = new Map<string, { quando: number; dati: Promise<T> }>()
  // Durante il build il processo vive pochi minuti: la cache vale per tutto il build. Le pagine
  // generate a ogni richiesta (offerte) girano in un processo che vive molto di piu': dopo 5 minuti
  // (1 sui siti delle agenzie) i dati condivisi (azienda, menu, destinazioni) vengono riletti.
  return () => {
    const chiave = chiaveMemoria()
    const nota = memorie.get(chiave)
    if (nota && Date.now() - nota.quando <= (AGENZIE ? 60_000 : 300_000)) return nota.dati
    const dati = fn()
    memorie.set(chiave, { quando: Date.now(), dati })
    // un errore o un risultato vuoto non resta in cache: la chiamata dopo riprova
    const togli = () => {
      if (memorie.get(chiave)?.dati === dati) memorie.delete(chiave)
    }
    dati.then(r => {
      if (r == null || (Array.isArray(r) && r.length === 0)) togli()
    }, togli)
    return dati
  }
}

// Durante la build un elenco di pagine vuoto vuol dire quasi sempre che il database non ha risposto (server
// riavviato, rete): si riprova e, se resta vuoto, la build FALLISCE. Cosi' Vercel tiene online la versione
// precedente invece di pubblicare un sito senza strutture, categorie e destinazioni.
async function nonVuoto<T>(nome: string, leggi: () => Promise<T[]>): Promise<T[]> {
  let ultimo = 'elenco vuoto'
  for (let tentativo = 1; tentativo <= 5; tentativo++) {
    try {
      const r = await leggi()
      if (r.length > 0) return r
    } catch (e) {
      ultimo = e instanceof Error ? e.message : String(e)
    }
    await new Promise(ok => setTimeout(ok, 10_000 * tentativo))
  }
  throw new Error(`${nome}: nessun dato dal database dopo 5 tentativi (${ultimo}). Build interrotta per non pubblicare un sito vuoto.`)
}

async function _getAzienda() {
  const { data } = await supabase
    .from('azienda')
    .select(
      'ragione_sociale, nome_commerciale, telefono, cellulare, numero_whatsapp, sito_web, indirizzo, colore_primario, colore_secondario, slideshow_copertina_attivo, logo_orizzontale_url, logo_png_url'
    )
    .eq('attiva', true)
    .maybeSingle()
  return data
}
export const getAzienda = memoize(_getAzienda)

export interface SlideSito {
  url: string
  titolo: string | null
  sottotitolo: string | null
  link: string | null
}

// Foto dello slideshow di una sezione del sito (home, strutture, destinazioni, tour, offerte), gestite nel
// gestionale in Impostazioni -> Slideshow del sito. Solo quelle attive, nell'ordine scelto.
export async function getSlideshow(sezione: 'home' | 'strutture' | 'destinazioni' | 'tour' | 'offerte'): Promise<SlideSito[]> {
  const { data } = await supabase
    .from('sito_slideshow')
    .select('url, titolo, sottotitolo, link')
    .eq('sezione', sezione)
    .eq('attiva', true)
    .order('ordine')
  return (data ?? []) as SlideSito[]
}

export async function getCopertinaHomepage() {
  return (await getSlideshow('home')).map(r => r.url)
}

// Tutte le strutture visibili sul sito, con quello che serve agli elenchi: si legge una volta e le pagine scelgono da qui.
// Con il catalogo acceso ci sono anche quelle di Travelgo, con destinazione e tipologia portate su quelle dell'agenzia.
const strutturePubbliche = memoize(async () => {
  const leggi = async () => {
    const righe = []
    for (let da = 0; ; da += 1000) {
      const { data } = await supabase
        .from('strutture')
        .select('id, slug, nome, localita, regione, stelle, formula, tipologia_id, destinazione_id, data_aggiornamento_contenuti, updated_at')
        .eq('attiva', true).eq('visibile_sito', true)
        .not('slug', 'is', null)
        .range(da, da + 999)
      righe.push(...(data ?? []))
      if ((data ?? []).length < 1000) break
    }
    return righe
  }
  const righe = await ancheCatalogo(leggi)
  if (!conCatalogo()) return righe
  const [{ alias: dest }, { alias: tip }] = await Promise.all([geografia(), tipologieTutte()])
  return righe.map(r => ({
    ...r,
    destinazione_id: dest.get(r.destinazione_id) ?? r.destinazione_id,
    tipologia_id: tip.get(r.tipologia_id) ?? r.tipologia_id,
  }))
})

export async function getSlugStruttureAttive() {
  return nonVuoto('strutture attive', async () => (await strutturePubbliche()).map(r => r.slug as string))
}

export const getStruttureSitemap = () => strutturePubbliche()

// Come getStruttureElenco, con in piu' sezione (es. estero), tipologia (es. hotel) e destinazione (la sua e quella della regione
// che la contiene): servono ai filtri a cascata delle pagine /strutture/ e /destinazioni/, che mostrano subito le strutture.
export async function getStruttureConFiltri() {
  const [destinazioni, tipologie] = await Promise.all([destinazioniPubbliche(), getTipologieStruttura()])
  const perId = new Map(destinazioni.map(d => [d.id, d]))
  const tipologiaPerId = new Map(tipologie.map(t => [t.id, t.slug]))
  const strutture = await getStruttureElenco()
  return strutture.map(st => {
    const d = st.destinazione_id ? perId.get(st.destinazione_id) : undefined
    const padre = d?.parent_id ? perId.get(d.parent_id) : undefined
    return {
      ...st,
      sezione: d ? slugifica(d.categoria_nome) : '',
      tipologia: (st.tipologia_id && tipologiaPerId.get(st.tipologia_id)) || '',
      dest: [d?.slug, padre?.slug].filter(Boolean).join(' '),
    }
  })
}

export async function getStruttureElenco() {
  return conCopertine(await strutturePubbliche())
}

// Non filtriamo per struttura_id qui: con centinaia di strutture la lista
// di ID in un `.in()` genera un URL troppo lungo e la query fallisce in
// silenzio (nessun errore visibile, solo dati vuoti). Prendiamo tutte le
// foto immagine (ordinate) e scegliamo qui la prima per struttura: quella
// con copertina=true se c'e', altrimenti la prima per `ordine` - stesso
// criterio di riserva gia' usato dalla scheda struttura, cosi' una foto
// caricata ma non segnata come copertina compare comunque nelle pagine
// di elenco invece di sparire.
// Chiamata da ogni pagina di elenco (Home, Categoria, Destinazioni,
// Strutture): memoizzata, e' sempre la stessa query per l'intera build.
const getTutteCopertine = memoize(async () => {
  const leggi = async () => {
    const { data } = await supabase
      .from('struttura_media')
      .select('struttura_id, url, copertina, ordine')
      .eq('tipo', 'immagine')
      .order('copertina', { ascending: false })
      .order('ordine', { ascending: true })
    return data ?? []
  }
  return conCatalogo() ? [...(await leggi()), ...(await nelCatalogo(leggi))] : leggi()
})

async function conCopertine<T extends { id: string }>(strutture: T[]): Promise<(T & { copertina: string | null })[]> {
  if (strutture.length === 0) return []
  const foto = await getTutteCopertine()
  const copertinaPerStruttura = new Map<string, string>()
  for (const f of foto) {
    if (!copertinaPerStruttura.has(f.struttura_id)) copertinaPerStruttura.set(f.struttura_id, f.url)
  }
  return strutture.map(s => ({ ...s, copertina: copertinaPerStruttura.get(s.id) ?? null }))
}

// Tipologie di struttura (Hotel, Villaggio, B&B, Casa vacanza, Nave da
// crociera...): catalogo gestito in Impostazioni nel gestionale, mai
// hardcoded qui. Aggiungerne una nuova la' la fa comparire anche nel menu
// del sito, senza bisogno di toccare questo codice.
const tipologieTutte = memoize(async () => {
  const leggi = async () => {
    const { data } = await supabase
      .from('tipologie_struttura')
      .select('id, nome, ordine')
      .eq('attiva', true)
      .order('ordine')
      .order('nome')
    return (data ?? []).map(t => ({ ...t, slug: slugifica(t.nome) }))
  }
  const tutte = await ancheCatalogo(leggi)
  // id del catalogo -> id della stessa tipologia dell'agenzia
  const alias = new Map<string, string>()
  if (conCatalogo()) for (const t of await nelCatalogo(leggi)) alias.set(t.id, tutte.find(m => m.slug === t.slug)!.id)
  return { tutte, alias }
})
export const getTipologieStruttura = memoize(async () => {
  const { tutte } = await tipologieTutte()
  if (!AGENZIE) return tutte
  // siti delle agenzie: niente voci di menu che porterebbero a una pagina vuota
  const usate = new Set((await strutturePubbliche()).map(s => s.tipologia_id))
  return tutte.filter(t => usate.has(t.id))
})

export async function getStruttureTipologia(tipologiaSlug: string) {
  const tipologie = await getTipologieStruttura()
  const tipologia = tipologie.find(t => t.slug === tipologiaSlug)
  if (!tipologia) return { tipologia: null, strutture: [] }
  return { tipologia, strutture: (await getStruttureElenco()).filter(s => s.tipologia_id === tipologia.id) }
}

// Chiamata piu' volte per ogni pagina /regione/ (getStaticPaths + lookup
// per ciascuna): memoizzata come le altre.
async function _getRegioni() {
  const { data } = await supabase
    .from('strutture')
    .select('regione')
    .eq('attiva', true).eq('visibile_sito', true)
    .not('regione', 'is', null)
  const conteggio = new Map<string, number>()
  for (const riga of data ?? []) {
    const nome = nomeRegioneNormalizzato(riga.regione as string)
    conteggio.set(nome, (conteggio.get(nome) ?? 0) + 1)
  }
  return Array.from(conteggio, ([nome, totale]) => ({ nome, slug: slugifica(nome), totale }))
    .sort((a, b) => b.totale - a.totale)
}
export const getRegioni = memoize(_getRegioni)

// La tabella destinazioni non e' leggibile in anonimo (RLS: solo utenti
// autenticati del gestionale). L'unico accesso pubblico e' questa RPC
// (security definer), la stessa gia' usata dal modulo WhatsApp: qui e'
// stata estesa per restituire anche lo slug, che prima non esponeva.
// E' la funzione piu' riusata di tutte (Header, Footer, Home, Categoria,
// Destinazioni, Offerte, sitemap, llms.txt...): memoizzata, altrimenti la
// stessa lista di destinazioni viene rifatta a ogni singola pagina.
// Si mostrano SOLO le destinazioni che hanno almeno una struttura attiva (propria o in una destinazione figlia):
// una destinazione senza strutture (e senza offerte, che dipendono da una struttura) non compare nei menu,
// negli elenchi ne' come pagina. Se la lettura delle strutture non riesce si torna all'elenco completo,
// meglio di nascondere tutto per un errore momentaneo.
type Destinazione = { id: string; nome: string; slug: string | null; parent_id: string | null; categoria_nome: string; copertina_url?: string | null }

// Destinazioni dell'agenzia e, con il catalogo acceso, quelle di Travelgo che l'agenzia non ha: la stessa destinazione (stesso slug)
// resta una sola, e `alias` porta l'id del catalogo su quello dell'agenzia.
const geografia = memoize(async () => {
  const leggi = async () => ((await supabase.rpc('destinazioni_pubbliche')).data ?? []) as Destinazione[]
  const tutte = await leggi()
  const alias = new Map<string, string>()
  if (conCatalogo()) {
    const sezioni = new Map(tutte.map(d => [slugifica(d.categoria_nome), d.categoria_nome]))
    const nuove = []
    for (const d of await nelCatalogo(leggi)) {
      const mia = tutte.find(m => m.slug && m.slug === d.slug)
      if (mia) {
        alias.set(d.id, mia.id)
        if (!mia.copertina_url && d.copertina_url) mia.copertina_url = d.copertina_url
      }
      else nuove.push(d)
    }
    for (const d of nuove) tutte.push({ ...d, parent_id: (d.parent_id && alias.get(d.parent_id)) ?? d.parent_id, categoria_nome: sezioni.get(slugifica(d.categoria_nome)) ?? d.categoria_nome })
  }
  return { tutte, alias }
})

const destinazioniPubbliche = memoize(async () => {
  const { tutte } = await geografia()
  const conStrutture = new Set((await strutturePubbliche()).map(s => s.destinazione_id).filter(Boolean))
  if (conStrutture.size === 0) return AGENZIE ? [] : tutte
  // una destinazione "regione" vale se ha strutture lei o una delle figlie
  const conContenuto = new Set<string>(conStrutture)
  for (const d of tutte) if (d.parent_id && conStrutture.has(d.id)) conContenuto.add(d.parent_id)
  return tutte.filter(d => conContenuto.has(d.id))
})

// Header e Footer la chiamano su ogni pagina (735 pagine x 2): memoizzata
// come le funzioni sopra, stesso motivo.
async function _getDestinazioniPerCategoria() {
  const destinazioni = await destinazioniPubbliche()
  // L'ordine delle categorie viene dalla RPC (ordinata per categorie_destinazione.ordine,
  // impostato in Impostazioni nel gestionale): niente elenco fisso da tenere aggiornato
  // qui ogni volta che si aggiunge o riordina una categoria. Set preserva l'ordine
  // di prima comparsa, quindi basta raccogliere i nomi nell'ordine gia' arrivato dalla RPC.
  const nomiCategorie = [...new Set(destinazioni.map(d => d.categoria_nome))]

  return nomiCategorie.map(nome => ({
    nome,
    // Le categorie (Mare Italia, Estero...) non hanno un proprio slug nel
    // database: lo slug si deriva dal nome, come per le tipologie struttura,
    // e alimenta la pagina /categoria/<slug>/ con tutte le strutture della
    // categoria (raggiunta cliccando l'intestazione nel menu Destinazioni).
    slug: slugifica(nome),
    destinazioni: destinazioni.filter(d => d.categoria_nome === nome && d.parent_id === null && d.slug),
  }))
}
export const getDestinazioniPerCategoria = memoize(_getDestinazioniPerCategoria)

// Percorso "dove siamo" di una destinazione: sezione (Estero) > gruppo (Medio Raggio, se esiste) > destinazione.
// Ogni voce ha il suo indirizzo, tranne l'ultima che e' la pagina stessa.
export async function percorsoDestinazione(destinazioneId: string | null | undefined) {
  if (!destinazioneId) return [] as { nome: string; href: string }[]
  const tutte = await destinazioniPubbliche()
  const destinazione = tutte.find(d => d.id === destinazioneId)
  if (!destinazione) return []
  const genitore = destinazione.parent_id ? tutte.find(d => d.id === destinazione.parent_id) : null
  const voci: { nome: string; href: string }[] = [{ nome: destinazione.categoria_nome, href: `/categoria/${slugifica(destinazione.categoria_nome)}/` }]
  if (genitore?.slug) voci.push({ nome: genitore.nome.trim(), href: `/destinazioni/${genitore.slug}/` })
  if (destinazione.slug) voci.push({ nome: destinazione.nome.trim(), href: `/destinazioni/${destinazione.slug}/` })
  return voci
}

export async function getSlugCategorie() {
  return nonVuoto('categorie', async () => {
    const categorie = await getDestinazioniPerCategoria()
    return categorie.map(c => c.slug)
  })
}

// Tutte le strutture della categoria (es. tutto l'"Estero": Zanzibar,
// Mauritius, Seychelles...), non di una singola destinazione: usata dalla
// pagina /categoria/<slug>/, raggiunta cliccando l'intestazione della
// categoria nel menu, non una singola voce.
export async function getStruttureCategoria(categoriaSlug: string) {
  const categorie = await getDestinazioniPerCategoria()
  const categoria = categorie.find(c => c.slug === categoriaSlug)
  if (!categoria) return { categoria: null, destinazioni: [], strutture: [] }

  const destinazioni = await destinazioniPubbliche()
  // Include anche le destinazioni figlie (es. Ischia sotto Campania), non
  // solo le principali mostrate nel menu: una struttura e' quasi sempre
  // assegnata alla figlia, mai al livello regione.
  const idDaCercare = destinazioni.filter(d => d.categoria_nome === categoria.nome).map(d => d.id)
  const strutture = (await getStruttureElenco()).filter(s => idDaCercare.includes(s.destinazione_id))
  return { categoria, destinazioni: categoria.destinazioni, strutture }
}

export async function getSlugDestinazioni() {
  return nonVuoto('destinazioni', async () => {
    const destinazioni = await destinazioniPubbliche()
    return destinazioni.map(d => d.slug).filter((s): s is string => Boolean(s))
  })
}

// Per ogni destinazione: una foto (quella scelta nel gestionale, altrimenti la copertina della prima struttura) e quante strutture ha, comprese quelle
// delle destinazioni figlie (una regione raccoglie le sue). Serve alle schede della pagina /destinazioni/.
export async function getCopertineDestinazioni() {
  const destinazioni = await destinazioniPubbliche()
  const conFoto = await getStruttureElenco()
  const per = new Map<string, { copertina: string | null; strutture: number }>()
  for (const d of destinazioni) {
    const ids = new Set([d.id, ...destinazioni.filter(x => x.parent_id === d.id).map(x => x.id)])
    const sue = conFoto.filter(r => ids.has(r.destinazione_id))
    per.set(d.id, { copertina: d.copertina_url || (sue.find(r => r.copertina)?.copertina ?? null), strutture: sue.length })
  }
  return per
}

export async function getStruttureDestinazione(slug: string) {
  const destinazioni = await destinazioniPubbliche()
  const destinazione = destinazioni.find(d => d.slug === slug)
  if (!destinazione) return { destinazione: null, strutture: [] }

  // Una destinazione "regione" (parent_id nullo, es. Campania) non ha quasi
  // mai strutture assegnate direttamente a lei: raccogliamo anche quelle
  // delle destinazioni figlie (es. Ischia, Cilento), altrimenti la pagina
  // regione risulterebbe quasi sempre vuota.
  const figlie = destinazioni.filter(d => d.parent_id === destinazione.id)
  const idDaCercare = [destinazione.id, ...figlie.map(f => f.id)]

  return { destinazione, strutture: (await getStruttureElenco()).filter(s => idDaCercare.includes(s.destinazione_id)) }
}

// Albero regione -> destinazioni figlie, per il filtro laterale nelle
// pagine /destinazioni/. Non e' solo "Mare Italia" (Puglia -> Puglia
// Salento): anche altre categorie possono avere questa gerarchia a due
// livelli (es. Estero: Lungo/Medio/Corto Raggio -> Maldive, Grecia...),
// decisa liberamente in Destinazioni nel gestionale, non fissa nel codice.
export async function getGerarchiaRegioniDestinazioni(categoriaNome: string) {
  const destinazioni = await destinazioniPubbliche()
  const regioni = destinazioni.filter(d => d.categoria_nome === categoriaNome && d.parent_id === null && d.slug)
  return regioni
    .map(r => ({
      id: r.id,
      nome: r.nome.trim(),
      slug: r.slug as string,
      figlie: destinazioni
        .filter(d => d.parent_id === r.id && d.slug)
        .map(f => ({ nome: f.nome.trim(), slug: f.slug as string })),
    }))
// L'ordine e' quello impostato nel gestionale (Corto, Medio, Lungo Raggio), gia' applicato dalla RPC: niente ordine alfabetico
}

// La scheda dell'agenzia; se non c'e' e il catalogo e' acceso, quella di Travelgo (`catalogo`: i suoi prezzi si leggono da la').
export async function getStrutturaCompleta(slug: string) {
  const mia = await strutturaCompleta(slug)
  if (mia || !conCatalogo()) return mia && { ...mia, catalogo: false }
  const sua = await nelCatalogo(() => strutturaCompleta(slug))
  if (!sua) return null
  const { alias } = await geografia()
  return { ...sua, catalogo: true, struttura: { ...sua.struttura, destinazione_id: alias.get(sua.struttura.destinazione_id) ?? sua.struttura.destinazione_id } }
}

async function strutturaCompleta(slug: string) {
  const { data: struttura } = await supabase
    .from('strutture')
    .select('*, tipologie_struttura(nome, etichetta_camera, etichette_extra)')
    .eq('slug', slug)
    .eq('attiva', true).eq('visibile_sito', true)
    .maybeSingle()
  if (!struttura) return null

  // destinazioni non e' leggibile in anonimo (vedi destinazioniPubbliche
  // sopra): risolviamo nome/slug della destinazione da li', non con un
  // embed diretto sulla tabella che tornerebbe sempre null.
  const tutteDestinazioni = await destinazioniPubbliche()
  const destinazioneStruttura = struttura.destinazione_id
    ? tutteDestinazioni.find(d => d.id === struttura.destinazione_id) ?? null
    : null
  const strutturaConDestinazione = {
    ...struttura,
    destinazioni: destinazioneStruttura
      ? { nome: destinazioneStruttura.nome, slug: destinazioneStruttura.slug, categoria_nome: destinazioneStruttura.categoria_nome }
      : null,
  }

  const [{ data: servizi }, { data: camere }, { data: prezzi }, { data: riduzioni }, { data: media }] = await Promise.all([
    supabase
      .from('struttura_servizi')
      .select('servizi_struttura(nome, categoria)')
      .eq('struttura_id', struttura.id),
    supabase
      .from('tipologie_camera')
      .select('id, nome, capienza_max, note, tipologia_camera_media(url, copertina, ordine)')
      .eq('struttura_id', struttura.id)
      .eq('attiva', true)
      .order('ordine'),
    supabase
      .from('prezzi_camera')
      .select('id, data_inizio, data_fine, prezzo_notte, prezzo_manuale, tipologie_camera!inner(nome, struttura_id), trattamenti(nome)')
      .eq('tipologie_camera.struttura_id', struttura.id)
      .order('data_inizio'),
    supabase
      .from('riduzioni_letto')
      .select('posizione_letto, eta_da, eta_a, tipo_riduzione, valore, note')
      .eq('struttura_id', struttura.id),
    supabase
      .from('struttura_media')
      .select('url, copertina, ordine')
      .eq('struttura_id', struttura.id)
      .eq('tipo', 'immagine')
      .order('copertina', { ascending: false })
      .order('ordine'),
  ])

  const righeServizi = (servizi ?? [])
    .map(r => r.servizi_struttura)
    .filter((s): s is { nome: string; categoria: string | null } => Boolean(s))
  const nomiServizi = new Set(righeServizi.map(s => s.nome))
  const serviziBambini = righeServizi.filter(s => s.categoria === 'Bambini e ragazzi').map(s => s.nome)

  // Stesso raggruppamento per categoria usato nel form del gestionale
  // (EditStrutturaForm), cosi' la pagina pubblica mostra esattamente le
  // stesse categorie di servizi, nello stesso ordine.
  const ORDINE_CATEGORIE = ['Struttura', 'Camere', 'Spiaggia', 'Bambini e ragazzi']
  const perCategoria = new Map<string, string[]>()
  for (const s of righeServizi) {
    const categoria = s.categoria ?? 'Altro'
    if (!perCategoria.has(categoria)) perCategoria.set(categoria, [])
    perCategoria.get(categoria)!.push(s.nome)
  }
  const serviziPerCategoria = [...perCategoria.entries()]
    .sort(([a], [b]) => {
      const ia = ORDINE_CATEGORIE.indexOf(a)
      const ib = ORDINE_CATEGORIE.indexOf(b)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
    .map(([categoria, nomi]) => ({ categoria, nomi: nomi.sort((a, b) => a.localeCompare(b, 'it')) }))

  // Un prezzo puo' arrivare con tipologie_camera nullo se il filtro embedded
  // di Supabase (eq su relazione) non ha corrispondenze dirette: escludiamo
  // le righe orfane per sicurezza.
  const prezziValidi = (prezzi ?? []).filter(p => p.tipologie_camera)

  // Ogni tipologia camera puo' avere piu' foto (galleria propria, come per
  // la struttura): qui riordinate copertina-prima cosi' la pagina mostra
  // sempre la stessa foto principale che vede l'agenzia nel gestionale.
  const camereConFoto = (camere ?? []).map(c => ({
    ...c,
    foto: [...(c.tipologia_camera_media ?? [])]
      .sort((a, b) => Number(b.copertina) - Number(a.copertina) || a.ordine - b.ordine)
      .map(m => m.url),
  }))

  return {
    struttura: strutturaConDestinazione,
    servizi: nomiServizi,
    serviziPerCategoria,
    animaliAmmessi: nomiServizi.has('Animali ammessi'),
    animazione: nomiServizi.has('Animazione'),
    spiaggiaPrivata: nomiServizi.has('Spiaggia privata'),
    serviziBambini,
    camere: camereConFoto,
    prezzi: prezziValidi,
    riduzioni: riduzioni ?? [],
    galleria: (media ?? []).map(m => m.url),
  }
}

interface RigaOfferta {
  id: string
  slug: string | null
  titolo: string
  immagine_url: string | null
  prezzo_da: number | null
  valida_dal: string | null
  valida_al: string | null
  timer_scadenza: string | null
  // Relazione 1:1 (dettaglio_offerta_struttura non ha una propria chiave
  // primaria: offerta_id la fa da chiave), quindi PostgREST la restituisce
  // come oggetto singolo, non come array.
  dettaglio_offerta_struttura: {
    struttura_id: string
    check_in: string | null
    check_out: string | null
    notti: number | null
    trattamento: string | null
    strutture: {
      slug: string | null
      nome: string
      localita: string | null
      regione: string | null
      formula: string | null
      stelle: number | null
      destinazione_id: string | null
    } | null
  } | null
}

// Ogni scheda struttura la chiama (per mostrare l'eventuale offerta attiva
// su quella struttura), quindi senza cache l'intera tabella offerte con
// tutti i join veniva ricaricata da zero per ognuna delle centinaia di
// pagine /struttura/: memoizzata, e' la stessa query indipendentemente da
// quale struttura la richiede.
const offerteConDettagli = memoize(async () => {
  const { data } = await supabase
    .from('offerte')
    .select(
      `id, slug, titolo, immagine_url, prezzo_da, valida_dal, valida_al, timer_scadenza,
       dettaglio_offerta_struttura!inner(struttura_id, check_in, check_out, notti, trattamento,
         strutture(slug, nome, localita, regione, formula, stelle, destinazione_id))`
    )
    .eq('attiva', true)
    .order('created_at', { ascending: false })

  const righe = (data ?? []) as unknown as RigaOfferta[]
  const strutturaIds = righe
    .map(r => r.dettaglio_offerta_struttura?.struttura_id)
    .filter((id): id is string => Boolean(id))

  const { data: bambiniGratisRighe } = strutturaIds.length
    ? await supabase
        .from('riduzioni_letto')
        .select('struttura_id')
        .in('struttura_id', strutturaIds)
        .eq('tipo_riduzione', 'gratuito')
    : { data: [] }
  const strutturaConBambiniGratis = new Set((bambiniGratisRighe ?? []).map(r => r.struttura_id))

  // Le offerte si filtrano per sezione (Mare Italia/Estero/Montagna/Crociere),
  // la stessa categoria usata da /categoria/ e /destinazioni/ — non piu' per
  // il campo di testo "regione", che e' un sistema di geografia a parte e
  // non conosce le sezioni (una "Puglia" nel testo non dice se e' Mare
  // Italia o altro). destinazioniPubbliche() e' l'unico accesso pubblico
  // alla tabella destinazioni (vedi sopra).
  const destinazioni = await destinazioniPubbliche()
  const categoriaPerDestinazioneId = new Map(destinazioni.map(d => [d.id, d.categoria_nome]))

  return righe
    .map(r => {
      const dettaglio = r.dettaglio_offerta_struttura
      const struttura = dettaglio?.strutture
      if (!dettaglio || !struttura?.slug) return null
      return {
        id: r.id,
        slug: r.slug,
        titolo: r.titolo,
        immagine: r.immagine_url,
        prezzoDa: r.prezzo_da,
        validaDal: r.valida_dal,
        validaAl: r.valida_al,
        timerScadenza: r.timer_scadenza,
        checkIn: dettaglio.check_in,
        checkOut: dettaglio.check_out,
        notti: dettaglio.notti,
        trattamento: dettaglio.trattamento,
        strutturaSlug: struttura.slug,
        strutturaNome: struttura.nome,
        localita: struttura.localita,
        regione: struttura.regione ? nomeRegioneNormalizzato(struttura.regione) : null,
        categoriaNome: struttura.destinazione_id ? categoriaPerDestinazioneId.get(struttura.destinazione_id) ?? null : null,
        formula: struttura.formula,
        stelle: struttura.stelle,
        bambiniGratis: strutturaConBambiniGratis.has(dettaglio.struttura_id),
      }
    })
    .filter((o): o is NonNullable<typeof o> => o !== null)
})

export async function getOfferte() {
  return offerteConDettagli()
}

// Sottoinsieme di offerte scelto dall'operatore (offerte.vetrina) per lo
// schermo vetrina in agenzia — vedi src/pages/vetrina/index.astro. Query
// dedicata (non riusa offerteConDettagli) perche' qui serve anche l'intera
// galleria di offerta_immagini, non solo la foto principale.
export async function getOfferteVetrina() {
  const { data } = await supabase
    .from('offerte')
    .select(
      `id, immagine_url, prezzo_da, partenza,
       dettaglio_offerta_struttura!inner(check_in, check_out, notti, trattamento,
         strutture(nome, localita, regione, formula, stelle)),
       offerta_immagini(url, ordine)`
    )
    .eq('attiva', true)
    .eq('vetrina', true)
    .order('created_at', { ascending: false })

  const righe = (data ?? []) as unknown as Array<{
    id: string
    immagine_url: string | null
    prezzo_da: number | null
    partenza: string | null
    dettaglio_offerta_struttura: {
      check_in: string | null
      check_out: string | null
      notti: number | null
      trattamento: string | null
      strutture: {
        nome: string
        localita: string | null
        regione: string | null
        formula: string | null
        stelle: number | null
      } | null
    } | null
    offerta_immagini: Array<{ url: string; ordine: number | null }>
  }>

  return righe
    .map(r => {
      const dettaglio = r.dettaglio_offerta_struttura
      const struttura = dettaglio?.strutture
      if (!dettaglio || !struttura) return null
      const galleria = [...r.offerta_immagini].sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0)).map(img => img.url)
      return {
        id: r.id,
        immagini: galleria.length > 0 ? galleria : r.immagine_url ? [r.immagine_url] : [],
        prezzoDa: r.prezzo_da,
        partenza: r.partenza,
        checkIn: dettaglio.check_in,
        checkOut: dettaglio.check_out,
        notti: dettaglio.notti,
        trattamento: dettaglio.trattamento,
        strutturaNome: struttura.nome,
        localita: struttura.localita,
        regione: struttura.regione ? nomeRegioneNormalizzato(struttura.regione) : null,
        formula: struttura.formula,
        stelle: struttura.stelle,
      }
    })
    .filter((o): o is NonNullable<typeof o> => o !== null)
}

export async function getOffertaStruttura(strutturaSlug: string) {
  const offerte = await offerteConDettagli()
  return offerte.find(o => o.strutturaSlug === strutturaSlug) ?? null
}

// Solo la descrizione di una struttura (o nave): serve alla pagina offerta, che la mostra
// dentro la scheda senza rimandare alla pagina della struttura.
// Scheda completa di una struttura trovata per nome (es. l'hotel del soggiorno di una crociera, che l'offerta
// riporta solo come nome). Se nell'anagrafica non c'e' (o non e' visibile sul sito) restituisce null.
export async function getStrutturaCompletaPerNome(nome: string) {
  const { data } = await supabase
    .from('strutture')
    .select('slug')
    .ilike('nome', nome.trim())
    .eq('attiva', true).eq('visibile_sito', true)
    .not('slug', 'is', null)
    .limit(1)
    .maybeSingle()
  return data?.slug ? getStrutturaCompleta(data.slug) : null
}

export async function getDescrizioneStruttura(slug: string): Promise<string | null> {
  const { data } = await supabase
    .from('strutture')
    .select('descrizione')
    .eq('slug', slug)
    .eq('attiva', true).eq('visibile_sito', true)
    .maybeSingle()
  const testo = (data?.descrizione ?? '').trim()
  return testo || null
}
