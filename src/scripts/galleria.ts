// Comportamento unico di TUTTE le gallery del sito (scheda struttura, camere, tour, offerte, nave/hotel):
//  - le foto scorrono da sole, una dopo l'altra;
//  - sotto la foto principale ci sono i puntini: fanno capire che ci sono altre foto e cliccandoli la foto cambia;
//  - frecce (se ci sono) e scorrimento col dito per cambiare a mano; chi interviene a mano ha il tempo di guardare.
// Come si usa: un contenitore con data-galleria e data-foto='["url1","url2",...]', che contiene l'immagine
// principale con data-galleria-img. Facoltativi dentro il contenitore: [data-galleria-prec], [data-galleria-succ],
// [data-galleria-contatore] (testo "1 / 11"); un elemento [data-galleria-puntini] dove mettere i puntini
// (altrimenti compaiono subito sotto il contenitore). Con una sola foto non compare niente.
// Dall'esterno (es. lightbox): radice.galleria = { vai(i), indice(), ferma(), riprendi() } e l'evento "galleria:cambia".

const INTERVALLO = 4500 // millisecondi tra una foto e la successiva
const PUNTINI_VISIBILI = 7 // con tante foto (es. 59) si mostrano solo i puntini vicini a quella attuale

export interface ApiGalleria {
  vai(indice: number): void
  indice(): number
  ferma(): void
  riprendi(): void
}

type RadiceGalleria = HTMLElement & { galleria?: ApiGalleria }

function avvia(radice: RadiceGalleria) {
  if (radice.galleria) return
  let foto: string[] = []
  try {
    foto = JSON.parse(radice.dataset.foto ?? '[]')
  } catch {
    foto = []
  }
  const img = radice.querySelector<HTMLImageElement>('[data-galleria-img]')
  if (!img || foto.length < 2) return

  const quante = foto.length
  const riduciMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let corrente = Math.min(Math.max(Number(radice.dataset.indice) || 0, 0), quante - 1)
  let timer: number | undefined
  let numeroCambio = 0
  // motivi per cui lo scorrimento automatico sta fermo
  const fermo = { visibile: true, scheda: false, focus: false, manuale: false }

  // ---- puntini ----
  const contenitore = document.createElement('div')
  contenitore.className = 'galleria-puntini'
  contenitore.setAttribute('role', 'group')
  contenitore.setAttribute('aria-label', 'Scegli la foto')
  const puntini = foto.map((_, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'galleria-puntini__punto'
    b.setAttribute('aria-label', `Foto ${i + 1} di ${quante}`)
    b.addEventListener('click', () => vai(i, true))
    contenitore.appendChild(b)
    return b
  })
  const dove = radice.querySelector<HTMLElement>('[data-galleria-puntini]')
  if (dove) dove.appendChild(contenitore)
  else radice.insertAdjacentElement('afterend', contenitore)

  function disegnaPuntini() {
    // finestra di puntini attorno alla foto attuale
    let inizio = 0
    let fine = quante - 1
    if (quante > PUNTINI_VISIBILI) {
      inizio = Math.min(Math.max(corrente - Math.floor(PUNTINI_VISIBILI / 2), 0), quante - PUNTINI_VISIBILI)
      fine = inizio + PUNTINI_VISIBILI - 1
    }
    puntini.forEach((p, i) => {
      const dentro = i >= inizio && i <= fine
      p.hidden = !dentro
      const attivo = i === corrente
      p.classList.toggle('galleria-puntini__punto--attivo', attivo)
      // i puntini ai margini della finestra si rimpiccioliscono se dopo ce ne sono altri
      p.classList.toggle('galleria-puntini__punto--piccolo', dentro && !attivo && ((i === inizio && inizio > 0) || (i === fine && fine < quante - 1)))
      if (attivo) p.setAttribute('aria-current', 'true')
      else p.removeAttribute('aria-current')
    })
  }

  const contatore = radice.querySelector<HTMLElement>('[data-galleria-contatore]')

  function vai(indice: number, manuale = false) {
    corrente = ((indice % quante) + quante) % quante
    disegnaPuntini()
    if (contatore) contatore.textContent = `${corrente + 1} / ${quante}`
    const url = foto[corrente]
    const questoCambio = ++numeroCambio
    // la foto nuova si carica prima, poi si sostituisce con una breve dissolvenza: niente buchi bianchi
    const anteprima = new Image()
    const sostituisci = () => {
      if (questoCambio !== numeroCambio) return
      img!.classList.add('galleria-sfuma')
      window.setTimeout(
        () => {
          if (questoCambio !== numeroCambio) return
          // la prima foto puo' essere ottimizzata con srcset: dalle altre si usa l'indirizzo scelto qui
          img!.removeAttribute('srcset')
          img!.removeAttribute('sizes')
          img!.src = url
          img!.classList.remove('galleria-sfuma')
        },
        riduciMovimento ? 0 : 180
      )
    }
    anteprima.onload = sostituisci
    anteprima.onerror = sostituisci
    anteprima.src = url
    // i puntini e le frecce non devono far scattare subito la foto dopo: a mano si riparte da capo
    if (manuale) {
      fermo.manuale = true
      window.setTimeout(() => {
        fermo.manuale = false
        aggiornaTimer()
      }, INTERVALLO)
    }
    aggiornaTimer()
    radice.dispatchEvent(new CustomEvent('galleria:cambia', { detail: { indice: corrente } }))
    // la foto dopo si prepara in anticipo
    const prossima = new Image()
    prossima.src = foto[(corrente + 1) % quante]
  }

  function aggiornaTimer() {
    window.clearInterval(timer)
    timer = undefined
    if (fermo.visibile && !fermo.scheda && !fermo.focus && !fermo.manuale) {
      timer = window.setInterval(() => vai(corrente + 1), INTERVALLO)
    }
  }

  // ---- comandi ----
  radice.querySelector('[data-galleria-prec]')?.addEventListener('click', () => vai(corrente - 1, true))
  radice.querySelector('[data-galleria-succ]')?.addEventListener('click', () => vai(corrente + 1, true))

  let toccoX: number | null = null
  radice.addEventListener('touchstart', e => { toccoX = e.touches[0]?.clientX ?? null }, { passive: true })
  radice.addEventListener('touchend', e => {
    if (toccoX == null) return
    const delta = (e.changedTouches[0]?.clientX ?? toccoX) - toccoX
    if (Math.abs(delta) > 40) vai(corrente + (delta < 0 ? 1 : -1), true)
    toccoX = null
  })

  // con la tastiera dentro la gallery lo scorrimento sta fermo
  radice.addEventListener('focusin', () => { fermo.focus = true; aggiornaTimer() })
  radice.addEventListener('focusout', () => { fermo.focus = false; aggiornaTimer() })
  document.addEventListener('visibilitychange', () => { fermo.visibile = !document.hidden; aggiornaTimer() })
  // fuori dallo schermo non serve far girare le foto
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(voci => {
      fermo.visibile = !document.hidden && voci.some(v => v.isIntersecting)
      aggiornaTimer()
    }).observe(radice)
  }

  radice.galleria = {
    vai: i => vai(i),
    indice: () => corrente,
    ferma: () => { fermo.scheda = true; aggiornaTimer() },
    riprendi: () => { fermo.scheda = false; aggiornaTimer() },
  }

  disegnaPuntini()
  if (contatore) contatore.textContent = `${corrente + 1} / ${quante}`
  aggiornaTimer()
}

document.querySelectorAll<HTMLElement>('[data-galleria]').forEach(avvia)
