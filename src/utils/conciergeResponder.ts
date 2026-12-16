import { PRODUCTS } from '../data/products';
import {
  CONSTELLATIONS,
  getConstellationFromDate,
  getMoonPhaseFromDate,
} from '../data/celestial';
import { Order, Product, UserConstellation } from '../types';

export interface ConciergeActionResult {
  reply: string;
  suggestedProducts: Product[];
  suggestedAction?: {
    label: string;
    view: string;
  };
}

const MONTH_NAMES: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function parseDateFromQuery(text: string): string | null {
  // ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // Month Name + Day (+ optional Year), e.g., "May 18", "October 24, 1996"
  const monthDayMatch = text.match(
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/i
  );
  if (monthDayMatch) {
    const monthIdx = MONTH_NAMES[monthDayMatch[1].toLowerCase()];
    const day = Number(monthDayMatch[2]);
    const year = monthDayMatch[3] ? Number(monthDayMatch[3]) : 1996;
    if (monthIdx !== undefined && day >= 1 && day <= 31) {
      return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY (treat standard MM/DD/YYYY)
  const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (slashMatch) {
    const [, m, d, y] = slashMatch;
    const monthNum = Number(m);
    const dayNum = Number(d);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  return null;
}

export function findSuggestedProductsForText(text: string): Product[] {
  const q = text.toLowerCase();
  const matched: Product[] = [];

  for (const product of PRODUCTS) {
    const nameLower = product.name.toLowerCase();
    const constLower = product.constellation.toLowerCase();
    if (
      q.includes(nameLower) ||
      q.includes(constLower) ||
      (product.constellation === 'UrsaMajor' && q.includes('ursa major'))
    ) {
      matched.push(product);
    }
  }

  if (matched.length > 0) return matched.slice(0, 3);

  // Category matches
  if (q.includes('necklace') || q.includes('pendant')) {
    return PRODUCTS.filter((p) => p.category === 'necklace' || p.category === 'pendant').slice(0, 3);
  }
  if (q.includes('ring') || q.includes('band') || q.includes('solitaire')) {
    return PRODUCTS.filter((p) => p.category === 'ring').slice(0, 3);
  }
  if (q.includes('bracelet') || q.includes('bangle') || q.includes('cuff')) {
    return PRODUCTS.filter((p) => p.category === 'bracelet').slice(0, 2);
  }
  if (q.includes('earring')) {
    return PRODUCTS.filter((p) => p.category === 'earrings').slice(0, 2);
  }

  // Price filter matches
  const underMatch = q.match(/(?:under|below|less than)\s*\$?\s*(\d[\d,]*)/);
  if (underMatch) {
    const limit = Number(underMatch[1].replace(/,/g, ''));
    if (!Number.isNaN(limit)) {
      return PRODUCTS.filter((p) => p.price <= limit).slice(0, 3);
    }
  }

  // Metal filter matches
  if (q.includes('platinum')) {
    return PRODUCTS.filter((p) => p.availableMetals.includes('Platinum 950')).slice(0, 3);
  }
  if (q.includes('rose gold')) {
    return PRODUCTS.filter((p) => p.availableMetals.includes('18k Rose Gold')).slice(0, 3);
  }
  if (q.includes('yellow gold')) {
    return PRODUCTS.filter((p) => p.availableMetals.includes('18k Yellow Gold')).slice(0, 3);
  }

  // Date-based constellation match
  const parsedDate = parseDateFromQuery(text);
  if (parsedDate) {
    const constName = getConstellationFromDate(parsedDate);
    const aligned = PRODUCTS.filter((p) => p.constellation === constName);
    if (aligned.length > 0) return aligned.slice(0, 2);
  }

  return [];
}

export function generateClientAtelierReply(
  message: string,
  context?: {
    orders?: Order[];
    savedConstellation?: UserConstellation | null;
  }
): ConciergeActionResult {
  const q = message.toLowerCase();

  // 1. Date of birth / Natal sky calculation
  const parsedDate = parseDateFromQuery(message);
  if (parsedDate) {
    const constellationKey = getConstellationFromDate(parsedDate);
    const constellationInfo = CONSTELLATIONS[constellationKey] || CONSTELLATIONS.Orion;
    const moonInfo = getMoonPhaseFromDate(parsedDate);
    const alignedProducts = PRODUCTS.filter((p) => p.constellation === constellationKey);
    const fallbackPiece = alignedProducts[0] || PRODUCTS[0];

    return {
      reply: `For ${parsedDate}, your natal alignment rests in ${constellationInfo.name} (${constellationInfo.latinName}) beneath a ${moonInfo.name}. ${constellationInfo.symbolism} Your signature aligned jewel is the ${fallbackPiece.name} ($${fallbackPiece.price.toLocaleString()}).`,
      suggestedProducts: alignedProducts.length > 0 ? alignedProducts.slice(0, 2) : [fallbackPiece],
      suggestedAction: { label: 'Open Constellation Finder', view: 'constellations' },
    };
  }

  // 2. Order status inquiry using live ShopContext orders
  if (q.includes('order') || q.includes('tracking') || q.includes('status')) {
    const latestOrder = context?.orders?.[0];
    if (latestOrder) {
      const itemSummary = latestOrder.items
        .map((i) => `${i.product.name} (${i.selectedMetal})`)
        .join(', ');
      return {
        reply: `Your most recent atelier commission is ${latestOrder.id}, placed on ${latestOrder.date} for ${itemSummary} ($${latestOrder.total.toLocaleString()}). Current status: ${latestOrder.status}. All orders ship via complimentary insured white-glove courier.`,
        suggestedProducts: latestOrder.items.map((i) => i.product).slice(0, 2),
      };
    }
    return {
      reply: 'Every Célune commission includes complimentary armored white-glove courier delivery and can be tracked inside your Account drawer under Orders.',
      suggestedProducts: [],
    };
  }

  // 3. Specific Constellation inquiries
  for (const [key, info] of Object.entries(CONSTELLATIONS)) {
    const searchKey = key === 'UrsaMajor' ? 'ursa major' : key.toLowerCase();
    if (q.includes(searchKey)) {
      const matched = PRODUCTS.filter((p) => p.constellation === key);
      return {
        reply: `${info.name} (${info.latinName}) — Element of ${info.element}, ${info.season} sky. ${info.symbolism} ${info.poeticNote}`,
        suggestedProducts: matched.length > 0 ? matched : [PRODUCTS[0]],
        suggestedAction: { label: 'Explore Constellations', view: 'constellations' },
      };
    }
  }

  // 4. Two Skies, One Moon / Bonds / Gifting
  if (
    q.includes('two skies') ||
    q.includes('shared') ||
    q.includes('bond') ||
    q.includes('couple') ||
    q.includes('sibling') ||
    q.includes('friend') ||
    q.includes('sister') ||
    q.includes('brother') ||
    q.includes('gift') ||
    q.includes('matching') ||
    q.includes('pair')
  ) {
    return {
      reply:
        'Our "Two Skies, One Moon" experience connects two birth dates beneath one shared lunar phase, creating The Shared Moon Set with an automatic 10% paired atelier privilege. For complementary non-identical pairings—such as Crescent Moon + Full Moon or Wave + Pearl—you can also compose your own duo in the Bond Builder.',
      suggestedProducts: [PRODUCTS[0], PRODUCTS[3], PRODUCTS[2]],
      suggestedAction: { label: 'Launch Two Skies, One Moon', view: 'twoskies' },
    };
  }

  // 5. Saved user constellation / "What is my constellation?"
  if (q.includes('my constellation') || q.includes('my moon') || q.includes('my sky')) {
    if (context?.savedConstellation) {
      const c = context.savedConstellation;
      const aligned = PRODUCTS.filter((p) => p.constellation === c.constellation);
      return {
        reply: `According to your Celestial Archive, ${c.name}'s sky is anchored in ${c.constellation} under a ${c.moonPhase} (${c.dob}). You can recalculate or explore another birth date anytime in our Constellation Experience.`,
        suggestedProducts: aligned.length > 0 ? aligned : [PRODUCTS[0]],
        suggestedAction: { label: 'Discover Your Sky', view: 'constellations' },
      };
    }
    return {
      reply: 'Share your date of birth here (for example, "May 18, 1998") or visit our interactive Constellation Experience to reveal your natal constellation, lunar phase, and aligned Célune pieces.',
      suggestedProducts: [PRODUCTS[0]],
      suggestedAction: { label: 'Discover Your Constellation', view: 'constellations' },
    };
  }

  // 6. Price / budget filtering
  const underMatch = q.match(/(?:under|below|less than|around|budget)\s*\$?\s*(\d[\d,]*)/);
  if (underMatch) {
    const limit = Number(underMatch[1].replace(/,/g, ''));
    const affordable = PRODUCTS.filter((p) => p.price <= limit);
    if (affordable.length > 0) {
      return {
        reply: `We have ${affordable.length} creations at or below $${limit.toLocaleString()}, including the ${affordable.map((p) => `${p.name} ($${p.price.toLocaleString()})`).slice(0, 3).join(', ')}.`,
        suggestedProducts: affordable.slice(0, 3),
        suggestedAction: { label: 'Open Shop Catalog', view: 'shop' },
      };
    }
    return {
      reply: `Our fine jewelry pieces begin at $1,380 for the 18k Rose Gold Lyra Moon Bracelet and $1,420 for the Platinum 950 Pisces Moon Pendant. You may also apply privilege code LUNAR10 in your bag for 10% savings.`,
      suggestedProducts: [PRODUCTS[6], PRODUCTS[1]],
    };
  }

  // 7. Category recommendations
  if (q.includes('necklace') || q.includes('pendant')) {
    return {
      reply:
        'For necklaces and pendants, our signature Orion Crescent Necklace ($1,850, 18k White Gold & VVS1 diamonds) and Cassiopeia Star Necklace ($2,450, Platinum 950) celebrate celestial geometry, while the Pisces Moon Pendant ($1,420) pairs a natural 8.5mm Akoya pearl with wave-sculpted platinum.',
      suggestedProducts: [PRODUCTS[0], PRODUCTS[5], PRODUCTS[1]],
      suggestedAction: { label: 'Browse Necklaces', view: 'shop' },
    };
  }

  if (q.includes('ring') || q.includes('band') || q.includes('solitaire')) {
    return {
      reply:
        'Our ring collection includes the Leo Full Moon Ring ($1,980, 18k Yellow Gold with a 2.4ct blue-flash moonstone), the Thalassa Wave Solitaire ($2,350, Platinum 950 & sea-foam aquamarine), and the Ursa Major Star Band ($1,540, brushed gold with 7 flush-set diamonds).',
      suggestedProducts: [PRODUCTS[3], PRODUCTS[7], PRODUCTS[9]],
      suggestedAction: { label: 'Browse Rings', view: 'shop' },
    };
  }

  if (q.includes('bracelet') || q.includes('bangle') || q.includes('cuff')) {
    return {
      reply:
        'We recommend the Gemini Twin Stars Bracelet ($2,100), an 18k gold open cuff with twin princess-cut diamonds, and the Lyra Moon Bracelet ($1,380) in 18k Rose Gold accented with seed pearls and a marquise diamond.',
      suggestedProducts: [PRODUCTS[2], PRODUCTS[6]],
      suggestedAction: { label: 'Browse Bracelets', view: 'shop' },
    };
  }

  if (q.includes('earring')) {
    return {
      reply:
        'The Cygnus Celestial Earrings ($1,720) arrange tapered baguette diamonds (0.55 ctw) in a graceful cross-wing silhouette available in 18k White Gold, 18k Yellow Gold, or Platinum 950.',
      suggestedProducts: [PRODUCTS[8]],
    };
  }

  // 8. Collections (Moon, Water, Constellations)
  if (q.includes('water') || q.includes('pearl') || q.includes('tide') || q.includes('ocean')) {
    const waterPieces = PRODUCTS.filter((p) => p.collection === 'water');
    return {
      reply:
        'Our Water pillar honors ocean swells, tides, and sustainable Akoya pearls—capturing the moon’s gravitational pull in undulating Platinum 950 and aquamarine.',
      suggestedProducts: waterPieces,
      suggestedAction: { label: 'View Water Collection', view: 'collections' },
    };
  }

  if (q.includes('moonstone') || q.includes('moon phase') || q.includes('lunar')) {
    const moonPieces = PRODUCTS.filter((p) => p.collection === 'moon');
    return {
      reply:
        'Our Moon pillar celebrates the transition between shadow and silver radiance—from New Moon brushed star bands to the 2.4ct moonstone Leo Full Moon Ring.',
      suggestedProducts: moonPieces,
      suggestedAction: { label: 'View Moon Collection', view: 'collections' },
    };
  }

  // 9. Shipping, returns, warranty, promo codes, brand story
  if (q.includes('shipping') || q.includes('delivery') || q.includes('return') || q.includes('warranty')) {
    return {
      reply:
        'Every Célune creation arrives via complimentary armored white-glove courier in a deep navy silk velvet coffret with a wax-sealed Astrometric Certificate, backed by our 30-day Solstice exchange privilege and lifetime diamond & pearl warranty.',
      suggestedProducts: [],
    };
  }

  if (q.includes('price') || q.includes('discount') || q.includes('code') || q.includes('promo')) {
    return {
      reply:
        'Pieces range from $1,380 to $2,450 in recycled 18k Gold and Platinum 950. You can apply privilege code LUNAR10 in your Atelier Bag for 10% off, or enjoy 10% automatically on paired Bond & Two Skies sets.',
      suggestedProducts: [PRODUCTS[0], PRODUCTS[1]],
    };
  }

  if (q.includes('story') || q.includes('celune') || q.includes('célune') || q.includes('who are you') || q.includes('about')) {
    return {
      reply:
        'Célune ("Jewellery Written in the Stars") is a luxury jewelry house inspired by moonlight, ocean tides, astrometric constellations, and human bonds—crafted in Paris and Geneva using recycled 18k gold, Platinum 950, VVS1 diamonds, and Akoya pearls.',
      suggestedProducts: [PRODUCTS[0], PRODUCTS[1]],
      suggestedAction: { label: 'Read Our Story', view: 'story' },
    };
  }

  // 10. Specific product name / metal match
  const matchedProducts = findSuggestedProductsForText(message);
  if (matchedProducts.length > 0) {
    const first = matchedProducts[0];
    return {
      reply: `I found ${first.name} ($${first.price.toLocaleString()}) in our ${first.collection.toUpperCase()} vault — ${first.description} Available in ${first.availableMetals.join(', ')}.`,
      suggestedProducts: matchedProducts,
    };
  }

  // Default welcoming guidance
  return {
    reply:
      'I can help you discover pieces by silhouette (necklaces, rings, bracelets, earrings), interpret your birth date’s constellation and lunar phase, curate a Two Skies, One Moon pairing, or check an existing commission. What calls to you today?',
    suggestedProducts: [PRODUCTS[0], PRODUCTS[3]],
    suggestedAction: { label: 'Explore Full Collection', view: 'shop' },
  };
}
