import { createClient } from '@supabase/supabase-js'
import { AGENZIE, agenzia } from './sito'

// Chiave anon, sola lettura: legge lo stesso database del gestionale, non
// scrive mai nulla da qui. RLS su strutture/struttura_servizi/tipologie_camera/
// prezzi_camera/riduzioni_letto/sconti_periodo gia' permette la lettura
// pubblica per le righe attive (nessuna policy nuova necessaria).
// Siti delle agenzie: ogni lettura dice l'agenzia della visita, e il database mostra solo le sue righe.
export const supabase = createClient(
  AGENZIE ? (globalThis as any).process.env.MOTORE_URL : import.meta.env.PUBLIC_SUPABASE_URL,
  import.meta.env.PUBLIC_SUPABASE_ANON_KEY,
  AGENZIE
    ? {
        auth: { persistSession: false },
        global: {
          fetch: (dove, opzioni) => {
            const intestazioni = new Headers(opzioni?.headers)
            intestazioni.set('X-Azienda-Host', agenzia()!.host)
            return fetch(dove, { ...opzioni, headers: intestazioni })
          },
        },
      }
    : undefined
)
