import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_N8N_WEBHOOK_URL =
  'https://deepika16.app.n8n.cloud/webhook/697b9a8e-cc34-48bd-978a-f1b734b920a7/chat';

function isSafeExternalHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254' ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractN8nReply(data: unknown): string {
  if (typeof data === 'string') return data.trim();
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    for (const key of ['output', 'response', 'text', 'message', 'reply']) {
      if (typeof obj[key] === 'string' && (obj[key] as string).trim()) {
        return (obj[key] as string).trim();
      }
    }
    if (Array.isArray(data) && data.length > 0) {
      return extractN8nReply(data[0]);
    }
  }
  return '';
}

const CELUNE_CATALOG_CONTEXT = `
You are the Célune Atelier Concierge for Célune Haute Joaillerie Céleste (Paris & Geneva).
Brand Tagline: "Jewellery Written in the Stars."
Secondary Line: "Where moonlight meets water, and every connection finds its constellation."
Tone: Refined, poetic, knowledgeable, quiet luxury. Never use generic astrology clichés or emojis.

Signature Collections:
- MOON: Lunar phases, moonstone & brushed metals.
- WATER: Ocean movement, tides, Akoya sea pearls, sea-foam aquamarine.
- CONSTELLATIONS (Signature Vault): Astrometric diamond pieces mapping real star coordinates.
- BONDS: Complementary (non-identical) paired jewelry for couples, siblings, friends, and families (10% Paired Privilege).

Featured Pieces:
1. Orion Crescent Necklace ($1,850) — 18k Recycled White Gold, VVS1 Diamonds (0.42 ctw), Waxing Crescent, Orion.
2. Pisces Moon Pendant ($1,420) — Platinum 950, 8.5mm Natural Akoya Pearl, Pavé Diamonds, New Moon, Pisces.
3. Gemini Twin Stars Bracelet ($2,100) — 18k Yellow Gold, Dual Princess-cut Diamonds (0.50 ctw), First Quarter, Gemini.
4. Leo Full Moon Ring ($1,980) — 18k Solid Yellow Gold, Blue-Flash Moonstone (2.4 ct), Full Moon, Leo.
5. Scorpio Lunar Pendant ($1,650) — 18k White Gold, Black Diamond (0.65 ct) & Royal Blue Sapphires, Waning Crescent, Scorpio.
6. Cassiopeia Star Necklace ($2,450) — Platinum 950, 5 Graduated Pear & Marquise Diamonds (0.78 ctw), Waxing Gibbous, Cassiopeia.
7. Lyra Moon Bracelet ($1,380) — 18k Rose Gold, Seed Pearls & Marquise Diamond, Waning Gibbous, Lyra.
8. Thalassa Wave Solitaire ($2,350) — Platinum 950, Sea-foam Aquamarine (1.8 ct), Waxing Gibbous, Cancer.
9. Cygnus Celestial Earrings ($1,720) — 18k White Gold, Tapered Baguette Diamonds (0.55 ctw), Full Moon, Cygnus.
10. Ursa Major Star Band ($1,540) — 18k Brushed Gold, 7 Flush-set Star Diamonds, New Moon, Ursa Major.

Signature Experiences:
- "Find the piece written for your sky" (Constellation Experience): Enter birth date to discover your natal constellation and lunar phase.
- "Two Skies, One Moon": Enter two birth dates to synthesize a Shared Moon, poetic story, and "The Shared Moon Set" (10% off paired pieces).
- Atelier Privilege Code: LUNAR10 (10% off).
- Complimentary armored white-glove delivery, 30-day Solstice exchange privilege, and lifetime diamond & pearl warranty.
Keep answers concise (2–4 sentences unless asked for details), serene, and helpful. Write in clean plain text without markdown symbols like ** or *.
`;

let n8nUnavailableUntil = 0;

interface ChatHistoryTurn {
  sender: 'user' | 'bot';
  text: string;
}

async function generateGeminiReply(
  message: string,
  history: ChatHistoryTurn[],
  clientContext?: string
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const recentTurns = history.slice(-8);
    const inputBlocks = [
      ...recentTurns.map((turn) => ({
        type: (turn.sender === 'user' ? 'user_input' : 'model_output') as 'user_input' | 'model_output',
        content: [{ type: 'text' as const, text: turn.text }],
      })),
      {
        type: 'user_input' as const,
        content: [{ type: 'text' as const, text: message }],
      },
    ];

    const systemInstruction = clientContext
      ? `${CELUNE_CATALOG_CONTEXT}\n\nClient Context:\n${clientContext}`
      : CELUNE_CATALOG_CONTEXT;

    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputBlocks,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'minimal' },
        store: false,
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 6000)),
    ]);

    const reply = interaction.output_text?.trim();
    return reply || null;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '64kb' }));

  app.post('/api/concierge', async (req, res) => {
    const rawMessage = req.body?.message;
    const rawSessionId = req.body?.sessionId;
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const rawClientContext = typeof req.body?.clientContext === 'string' ? req.body.clientContext.slice(0, 600) : '';

    if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
      res.status(400).json({ error: 'Please enter a message for the Célune Concierge.' });
      return;
    }

    const message = rawMessage.trim().slice(0, 2000);
    const sessionId =
      typeof rawSessionId === 'string' && rawSessionId.trim()
        ? rawSessionId.trim().slice(0, 128)
        : `celune-session-${Date.now()}`;

    const history: ChatHistoryTurn[] = rawHistory
      .filter(
        (item: unknown): item is ChatHistoryTurn =>
          Boolean(item) &&
          typeof item === 'object' &&
          ((item as ChatHistoryTurn).sender === 'user' || (item as ChatHistoryTurn).sender === 'bot') &&
          typeof (item as ChatHistoryTurn).text === 'string' &&
          (item as ChatHistoryTurn).text.trim().length > 0
      )
      .slice(-8)
      .map((item: ChatHistoryTurn) => ({
        sender: item.sender,
        text: item.text.trim().slice(0, 1000),
      }));

    const configuredWebhook = process.env.N8N_CHAT_WEBHOOK_URL?.trim() || DEFAULT_N8N_WEBHOOK_URL;
    const shouldTryN8n = Date.now() >= n8nUnavailableUntil;

    if (shouldTryN8n && isSafeExternalHttpsUrl(configuredWebhook)) {
      try {
        const webhookRes = await fetch(configuredWebhook, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            chatInput: message,
            message,
            text: message,
            sessionId,
            metadata: {
              brand: 'Célune',
              source: 'web_storefront',
            },
          }),
          signal: AbortSignal.timeout(2500),
        });

        if (webhookRes.ok) {
          const contentType = webhookRes.headers.get('content-type') || '';
          const payload = contentType.includes('application/json')
            ? await webhookRes.json()
            : await webhookRes.text();
          const reply = extractN8nReply(payload);
          if (reply) {
            res.json({ reply, source: 'n8n' });
            return;
          }
        } else {
          // Avoid blocking every chat turn for an offline/404 webhook
          n8nUnavailableUntil = Date.now() + 60_000;
        }
      } catch {
        n8nUnavailableUntil = Date.now() + 60_000;
      }
    }

    const geminiReply = await generateGeminiReply(message, history, rawClientContext);
    if (geminiReply) {
      res.json({ reply: geminiReply, source: 'gemini' });
      return;
    }

    // Signal client to use rich local catalog + astrometric responder seamlessly
    res.json({ reply: '', source: 'local-catalog' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build artifacts not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Célune Atelier server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
