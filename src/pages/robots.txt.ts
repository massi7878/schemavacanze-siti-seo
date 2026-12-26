import type { APIRoute } from 'astro'
import { sito } from '../lib/sito'

const REGOLE = `User-agent: *
Allow: /

User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Perplexity-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: CCBot
Allow: /

User-agent: Applebot-Extended
Allow: /

Sitemap: INDIRIZZO/sitemap.xml
`

export const GET: APIRoute = () => new Response(REGOLE.replace('INDIRIZZO/', sito().toString()), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
