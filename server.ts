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
Keep answers concise (2–4 sentences unless asked for details), serene, and helpful.
`;

function generateLocalAtelierReply(message: string): string {
  const q = message.toLowerCase();

  if (q.includes('necklace') || q.includes('pendant')) {
    return 'For necklaces, our signature Orion Crescent Necklace ($1,850 in 18k White Gold with VVS1 diamonds) and the five-diamond Cassiopeia Star Necklace ($2,450 in Platinum 950) are luminous choices. If you prefer pearl and water silhouettes, the Pisces Moon Pendant ($1,420) pairs an 8.5mm Akoya pearl with fluid platinum contours.';
  }

  if (q.includes('ring') || q.includes('band') || q.includes('solitaire')) {
    return 'Our ring vault features the Leo Full Moon Ring ($1,980) in 18k Yellow Gold with a 2.4ct blue-flash moonstone, the undulating Thalassa Wave Solitaire ($2,350) set with sea-foam aquamarine, and the Ursa Major Star Band ($1,540) mapped with seven flush-set diamonds.';
  }

  if (q.includes('bracelet') || q.includes('bangle') || q.includes('cuff')) {
    return 'We recommend the Gemini Twin Stars Bracelet ($2,100), an 18k gold open cuff with dual princess-cut diamonds, or the Lyra Moon Bracelet ($1,380) in 18k Rose Gold accented with natural seed pearls and a marquise diamond.';
  }

  if (q.includes('earring')) {
    return 'The Cygnus Celestial Earrings ($1,720) arrange tapered baguette diamonds along a refined cross-wing silhouette in 18k White Gold, catching light with subtle geometric clarity.';
  }

  if (q.includes('two skies') || q.includes('shared') || q.includes('bond') || q.includes('couple') || q.includes('pair') || q.includes('gift')) {
    return 'Our "Two Skies, One Moon" experience pairs two individuals’ birth dates to reveal both constellations united under a shared lunar phase, accompanied by The Shared Moon Set with a 10% paired atelier privilege. You may also compose custom complementary pairings—such as Crescent Moon + Full Moon or Wave + Pearl—in the Bond Builder.';
  }

  if (q.includes('constellation') || q.includes('birth') || q.includes('sky') || q.includes('moon')) {
    return 'In our "Find the piece written for your sky" experience, entering your date of birth reveals your natal constellation—such as Orion, Gemini, Cassiopeia, Pisces, or Scorpio—and exact lunar phase. Each alignment pairs naturally with bespoke pieces from The Lunar Constellation Collection.';
  }

  if (q.includes('order') || q.includes('shipping') || q.includes('delivery') || q.includes('return') || q.includes('warranty')) {
    return 'Every Célune commission includes complimentary armored white-glove courier delivery, a 30-day Solstice exchange privilege, and a lifetime diamond and pearl warranty. You can track crafting progress anytime inside your Account under Orders and your Celestial Archive.';
  }

  if (q.includes('price') || q.includes('discount') || q.includes('code') || q.includes('promo')) {
    return 'Our creations range from $1,380 for the Lyra Moon Bracelet to $2,450 for the Platinum 950 Cassiopeia Star Necklace. You may apply atelier privilege code LUNAR10 in your Atelier Bag for a 10% privilege, or enjoy 10% automatically on paired Bond sets.';
  }

  return 'Welcome to Célune Haute Joaillerie. Our creations unite astrometric constellations with the quiet movement of moonlight on water—from the signature Orion Crescent Necklace ($1,850) to bespoke Two Skies, One Moon pairings. Would you like a recommendation by silhouette, constellation, or gift occasion?';
}

async function generateAtelierFallbackReply(message: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const result = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: message,
        config: {
          systemInstruction: CELUNE_CATALOG_CONTEXT,
          temperature: 0.6,
          maxOutputTokens: 280,
        },
      });
      if (result.text && result.text.trim()) {
        return result.text.trim();
      }
    } catch {
      // Fall through cleanly to deterministic catalog responder
    }
  }
  return generateLocalAtelierReply(message);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '32kb' }));

  app.post('/api/concierge', async (req, res) => {
    const rawMessage = req.body?.message;
    const rawSessionId = req.body?.sessionId;

    if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
      res.status(400).json({ error: 'Please enter a message for the Célune Concierge.' });
      return;
    }

    const message = rawMessage.trim().slice(0, 2000);
    const sessionId =
      typeof rawSessionId === 'string' && rawSessionId.trim()
        ? rawSessionId.trim().slice(0, 128)
        : `celune-session-${Date.now()}`;

    const configuredWebhook = process.env.N8N_CHAT_WEBHOOK_URL?.trim() || DEFAULT_N8N_WEBHOOK_URL;

    if (isSafeExternalHttpsUrl(configuredWebhook)) {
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
          signal: AbortSignal.timeout(7000),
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
        }
      } catch {
        // n8n instance unreachable or timed out; fall through gracefully
      }
    }

    const fallbackReply = await generateAtelierFallbackReply(message);
    res.json({ reply: fallbackReply, source: 'atelier' });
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
