import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import {
  deduplicateSources,
  extractGroundedJson,
  normalizeCategory,
  normalizeSearchedVendors,
  normalizeWebQuotation,
  sanitizeHttpUrl,
} from './src/utils/vendorSearch.ts';
import type { GroundedSource, ResearchMode } from './src/types.ts';
import {
  buildNegotiationEmailDraft,
  buildRfqEmailDraft,
  discoverLocalVendorsMaps,
  generateLiveBudgetScenarios,
  optimizeBudgetLinesWithConstraints,
  retrieveAndVerifyProductPage,
  runGeminiPriceCompare,
  runProcurementAgent,
  searchProductsLive,
  searchRetailersForModel,
} from './server/procurementService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_PRIMARY = 'gemini-helium';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_DOC_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function stripDataUrlPrefix(base64OrDataUrl: string): { mimeType?: string; data: string } {
  const match = /^data:([^;]+);base64,(.+)$/.exec(base64OrDataUrl.trim());
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { data: base64OrDataUrl.trim() };
}

function extractCitationSources(interaction: { steps?: unknown[] }): GroundedSource[] {
  const rawSources: Array<{ url?: string; title?: string }> = [];
  for (const step of (interaction.steps ?? []) as Array<Record<string, unknown>>) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content as Array<Record<string, unknown>>) {
        if (block?.type === 'text' && Array.isArray(block.annotations)) {
          for (const ann of block.annotations as Array<Record<string, unknown>>) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string') {
              rawSources.push({
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title : undefined,
              });
            }
          }
        }
      }
    }
  }
  return deduplicateSources(rawSources);
}

function handleGeminiError(res: Response, err: unknown) {
  const message = err instanceof Error ? err.message : 'Unexpected Gemini API error';
  const status =
    /429|RESOURCE_EXHAUSTED/i.test(message)
      ? 429
      : /403|PERMISSION_DENIED|API_KEY_INVALID/i.test(message)
      ? 403
      : 502;
  console.error('[NestFlow Gemini API]', message);
  res.status(status).json({
    error:
      status === 429
        ? 'Gemini API rate limit reached. Please wait a moment and try again.'
        : status === 403
        ? 'Gemini API key permission issue. Verify your configured key in Settings > Secrets.'
        : `Gemini request failed: ${message}`,
  });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'NestFlow AI',
      aiConfigured: Boolean(getGeminiClient()),
      model: MODEL_PRIMARY,
    });
  });

  // NF-03: Contextual Gemini AI Planning Assistant
  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { message, projectContext, history } = req.body ?? {};
    if (typeof message !== 'string' || message.trim().length === 0 || message.length > 4000) {
      res.status(400).json({ error: 'Please enter a valid message (1–4000 characters).' });
      return;
    }

    try {
      const safeHistory = Array.isArray(history) ? history.slice(-6) : [];
      const historyTranscript = safeHistory
        .map((h: { role?: string; content?: string }) =>
          `${h.role === 'user' ? 'User' : 'NestFlow AI'}: ${String(h.content ?? '').slice(0, 600)}`
        )
        .join('\n');

      const prompt = [
        `Active Project Context (India / INR):`,
        JSON.stringify(projectContext ?? {}, null, 2).slice(0, 6000),
        historyTranscript ? `\nRecent Conversation:\n${historyTranscript}` : '',
        `\nUser Request:\n${message.trim()}`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: prompt,
        system_instruction:
          'You are NestFlow AI, a senior Indian interior architect and luxury event planning advisor specializing in Hyderabad and Indian residential & venue design (currency: INR ₹). Give concise, practical, domain-authentic advice grounded in the provided project context. Whenever helpful, also return a concrete structured suggestedAction that the user can apply in one click (such as adding a planning task, switching lighting preset, adding a 3D furniture/decor piece, or logging a budget item). Never fabricate verified live vendor availability.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: { type: 'string', description: 'Helpful, concise architectural/event response.' },
              suggestedAction: {
                type: 'object',
                properties: {
                  type: {
                    type: 'string',
                    enum: ['add_task', 'add_object', 'apply_lighting', 'add_budget'],
                  },
                  label: { type: 'string' },
                  title: { type: 'string' },
                  category: { type: 'string' },
                  modelType: { type: 'string' },
                  lightingPreset: { type: 'string', enum: ['morning', 'golden', 'evening', 'studio'] },
                  amountInr: { type: 'number' },
                },
                required: ['type', 'label'],
              },
            },
            required: ['reply'],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim() || '{"reply":"I could not generate a response."}';
      const parsed = JSON.parse(raw);
      res.json(parsed);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-11 & NF-14: Advanced Multimodal Image Reader -> Structured Spatial 3D JSON
  app.post('/api/gemini/analyze-image', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { imageBase64, mimeType, focusMode, notes } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ error: 'Please upload a valid image.' });
      return;
    }

    const stripped = stripDataUrlPrefix(imageBase64);
    const resolvedMime = (mimeType || stripped.mimeType || 'image/jpeg').toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(resolvedMime)) {
      res.status(400).json({ error: 'Unsupported image type. Upload JPEG, PNG, or WebP.' });
      return;
    }

    try {
      const promptText = `Analyze this ${String(focusMode || 'interior room')} photograph for NestFlow AI (Indian interior design & event spatial visualization).
Extract visible objects, spatial relationships, dominant colors (as 6-digit hex codes), architectural materials, lighting characteristics, and practical design opportunities.
Also estimate approximate room width, depth, height in meters and approximate object positions (estimatedX, estimatedZ centered around 0,0) so the user can generate an editable 3D scene.
Map each detected object to the closest supported 3D modelType from: sectional_sofa, armchair, coffee_table, dining_table, king_bed, kitchen_island, wardrobe, tv_console, vanity, planter, rug, chandelier, floor_lamp, wedding_stage, banquet_table, floral_arch, balcony_lounge.
Always clearly state in measurementDisclaimer that single-image measurements are rough estimates.
${typeof notes === 'string' && notes.trim() ? `User notes: ${notes.trim().slice(0, 500)}` : ''}`;

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: [
          { type: 'image', mime_type: resolvedMime, data: stripped.data },
          { type: 'text', text: promptText },
        ],
        generation_config: { thinking_level: 'medium' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              spaceType: { type: 'string' },
              architecturalStyle: { type: 'string' },
              estimatedRoomDimensions: {
                type: 'object',
                properties: {
                  widthMeters: { type: 'number' },
                  depthMeters: { type: 'number' },
                  heightMeters: { type: 'number' },
                  confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
                },
                required: ['widthMeters', 'depthMeters', 'heightMeters', 'confidence'],
              },
              dominantColors: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    hex: { type: 'string' },
                  },
                  required: ['name', 'hex'],
                },
              },
              materialsDetected: { type: 'array', items: { type: 'string' } },
              lightingAssessment: { type: 'string' },
              detectedObjects: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    modelType: { type: 'string' },
                    category: {
                      type: 'string',
                      enum: ['Living', 'Dining', 'Bedroom', 'Kitchen & Bath', 'Lighting', 'Event & Decor'],
                    },
                    estimatedX: { type: 'number' },
                    estimatedZ: { type: 'number' },
                    widthMeters: { type: 'number' },
                    depthMeters: { type: 'number' },
                    heightMeters: { type: 'number' },
                    colorHex: { type: 'string' },
                    material: {
                      type: 'string',
                      enum: ['linen', 'velvet', 'teak', 'walnut', 'marble', 'brass', 'plaster', 'glass'],
                    },
                  },
                  required: [
                    'name',
                    'modelType',
                    'category',
                    'estimatedX',
                    'estimatedZ',
                    'widthMeters',
                    'depthMeters',
                    'heightMeters',
                    'colorHex',
                    'material',
                  ],
                },
              },
              designOpportunities: { type: 'array', items: { type: 'string' } },
              measurementDisclaimer: { type: 'string' },
            },
            required: [
              'summary',
              'spaceType',
              'architecturalStyle',
              'estimatedRoomDimensions',
              'dominantColors',
              'materialsDetected',
              'lightingAssessment',
              'detectedObjects',
              'designOpportunities',
              'measurementDisclaimer',
            ],
          },
        },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(parsed);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-12: Floor Plan Intelligence
  app.post('/api/gemini/analyze-floorplan', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { imageBase64, mimeType } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ error: 'Please upload a floor plan image.' });
      return;
    }

    const stripped = stripDataUrlPrefix(imageBase64);
    const resolvedMime = (mimeType || stripped.mimeType || 'image/jpeg').toLowerCase();
    if (!ALLOWED_DOC_MIMES.has(resolvedMime)) {
      res.status(400).json({ error: 'Unsupported format. Upload JPEG, PNG, WebP, or PDF.' });
      return;
    }

    try {
      const contentBlock =
        resolvedMime === 'application/pdf'
          ? ({ type: 'document', mime_type: 'application/pdf', data: stripped.data } as const)
          : ({ type: 'image', mime_type: resolvedMime, data: stripped.data } as const);

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: [
          contentBlock,
          {
            type: 'text',
            text: `Analyze this architectural floor plan. Identify all distinct rooms, readable or estimated dimensions in meters, approximate layout positions (offsetX, offsetZ in meters centered around 0,0 so rooms sit adjacent without major overlap), count of doors and windows, circulation paths, and suggested furniture modelTypes (choose from: sectional_sofa, coffee_table, dining_table, king_bed, kitchen_island, wardrobe, tv_console, vanity, planter, rug, balcony_lounge). Provide a clear measurementDisclaimer noting manual verification is required.`,
          },
        ],
        generation_config: { thinking_level: 'medium' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              totalEstimatedAreaSqFt: { type: 'number' },
              circulationNotes: { type: 'array', items: { type: 'string' } },
              rooms: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    category: {
                      type: 'string',
                      enum: ['Living', 'Dining', 'Bedroom', 'Kitchen', 'Bathroom', 'Balcony', 'Hall', 'Courtyard'],
                    },
                    widthMeters: { type: 'number' },
                    depthMeters: { type: 'number' },
                    offsetX: { type: 'number' },
                    offsetZ: { type: 'number' },
                    doors: { type: 'integer' },
                    windows: { type: 'integer' },
                    suggestedFurniture: { type: 'array', items: { type: 'string' } },
                  },
                  required: [
                    'id',
                    'name',
                    'category',
                    'widthMeters',
                    'depthMeters',
                    'offsetX',
                    'offsetZ',
                    'doors',
                    'windows',
                    'suggestedFurniture',
                  ],
                },
              },
              measurementDisclaimer: { type: 'string' },
            },
            required: ['summary', 'totalEstimatedAreaSqFt', 'circulationNotes', 'rooms', 'measurementDisclaimer'],
          },
        },
        store: false,
      });

      const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
      res.json(parsed);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-10: Document & Quotation Reader
  app.post('/api/gemini/read-quotation', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { fileBase64, mimeType, rawText } = req.body ?? {};
    const hasFile = typeof fileBase64 === 'string' && fileBase64.length >= 32;
    const hasText = typeof rawText === 'string' && rawText.trim().length >= 10;

    if (!hasFile && !hasText) {
      res.status(400).json({ error: 'Upload a quotation PDF/image or paste quotation text.' });
      return;
    }

    try {
      const blocks: Array<
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'text'; text: string }
      > = [];

      if (hasFile) {
        const stripped = stripDataUrlPrefix(fileBase64);
        const resolvedMime = (mimeType || stripped.mimeType || 'image/jpeg').toLowerCase();
        if (!ALLOWED_DOC_MIMES.has(resolvedMime)) {
          res.status(400).json({ error: 'Unsupported document format. Use PDF, PNG, JPEG, or WebP.' });
          return;
        }
        blocks.push(
          resolvedMime === 'application/pdf'
            ? { type: 'document', mime_type: 'application/pdf', data: stripped.data }
            : { type: 'image', mime_type: resolvedMime, data: stripped.data }
        );
      }

      blocks.push({
        type: 'text',
        text: `Extract structured vendor quotation data in INR (₹). Identify vendor name, line items with amounts, subtotal, GST/taxes, grand total, inclusions, exclusions, and 2-3 practical negotiation/savings insights for Hyderabad market pricing.\n${
          hasText ? `\nQuotation Text:\n${String(rawText).slice(0, 8000)}` : ''
        }`,
      });

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: blocks,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              vendorName: { type: 'string' },
              documentType: { type: 'string' },
              currency: { type: 'string' },
              subtotalInr: { type: 'number' },
              taxInr: { type: 'number' },
              totalInr: { type: 'number' },
              lineItems: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    description: { type: 'string' },
                    quantity: { type: 'string' },
                    amountInr: { type: 'number' },
                  },
                  required: ['description', 'quantity', 'amountInr'],
                },
              },
              inclusions: { type: 'array', items: { type: 'string' } },
              exclusions: { type: 'array', items: { type: 'string' } },
              savingsNotes: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'vendorName',
              'documentType',
              'currency',
              'subtotalInr',
              'taxInr',
              'totalInr',
              'lineItems',
              'inclusions',
              'exclusions',
              'savingsNotes',
            ],
          },
        },
        store: false,
      });

      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-09: AI Budget Optimization
  app.post('/api/gemini/optimize-budget', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { projectName, projectType, location, totalBudgetInr, guestCount, budgetItems } = req.body ?? {};

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: `Generate Economy, Balanced, and Premium INR budget optimization plans for:
Project: ${String(projectName || 'NestFlow Project')} (${String(projectType || 'Residential Interior Design')})
Location: ${String(location || 'Hyderabad, India')}
Target Budget: ₹${Number(totalBudgetInr || 1500000)}
Guests: ${Number(guestCount || 0)}
Current Categories: ${JSON.stringify(budgetItems ?? []).slice(0, 4000)}
Provide practical Hyderabad/India material and vendor substitutions for each tier.`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              tiers: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    tier: { type: 'string', enum: ['Economy', 'Balanced', 'Premium'] },
                    totalEstimatedInr: { type: 'number' },
                    savingsVsCurrentInr: { type: 'number' },
                    summary: { type: 'string' },
                    categoryAdjustments: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          category: { type: 'string' },
                          recommendedInr: { type: 'number' },
                          rationale: { type: 'string' },
                        },
                        required: ['category', 'recommendedInr', 'rationale'],
                      },
                    },
                    substitutions: { type: 'array', items: { type: 'string' } },
                  },
                  required: [
                    'tier',
                    'totalEstimatedInr',
                    'savingsVsCurrentInr',
                    'summary',
                    'categoryAdjustments',
                    'substitutions',
                  ],
                },
              },
            },
            required: ['tiers'],
          },
        },
        store: false,
      });

      res.json(JSON.parse(interaction.output_text?.trim() || '{"tiers":[]}'));
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-04: Personalized Recommendations
  app.post('/api/gemini/recommendations', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { projectSummary } = req.body ?? {};
    try {
      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: `Provide 4 high-impact, tailored architectural interior or event planning recommendations for this Indian project:\n${JSON.stringify(
          projectSummary ?? {}
        ).slice(0, 4000)}`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              recommendations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    category: {
                      type: 'string',
                      enum: ['Spatial', 'Lighting', 'Budget', 'Decor', 'Event Flow'],
                    },
                    impact: { type: 'string' },
                    detail: { type: 'string' },
                  },
                  required: ['title', 'category', 'impact', 'detail'],
                },
              },
            },
            required: ['recommendations'],
          },
        },
        store: false,
      });

      res.json(JSON.parse(interaction.output_text?.trim() || '{"recommendations":[]}'));
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // NF-16: AI Visual Concept Generator (Design Board & Architectural Palette Specification)
  app.post('/api/gemini/visual-concept', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }

    const { roomName, theme, prompt, budgetInr } = req.body ?? {};
    if (typeof prompt !== 'string' || prompt.trim().length < 4) {
      res.status(400).json({ error: 'Describe the visual direction you want to generate.' });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: `Create a luxury architectural design concept board specification for "${String(
          roomName || 'Living Room'
        )}" with theme "${String(theme || 'Modern Hyderabad Luxury')}" and INR budget context ₹${Number(
          budgetInr || 600000
        )}.
User direction: ${prompt.trim().slice(0, 1200)}
Return a cohesive 5-color hex palette, curated materials, lighting recipe, 4 key spatial/decor interventions, and estimated execution cost in INR.`,
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              narrative: { type: 'string' },
              palette: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    hex: { type: 'string' },
                    role: { type: 'string' },
                  },
                  required: ['name', 'hex', 'role'],
                },
              },
              materials: { type: 'array', items: { type: 'string' } },
              lightingRecipe: { type: 'string' },
              keyInterventions: { type: 'array', items: { type: 'string' } },
              estimatedExecutionInr: { type: 'number' },
            },
            required: [
              'title',
              'narrative',
              'palette',
              'materials',
              'lightingRecipe',
              'keyInterventions',
              'estimatedExecutionInr',
            ],
          },
        },
        store: false,
      });

      res.json(JSON.parse(interaction.output_text?.trim() || '{}'));
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // Live Google Search Vendor Discovery (NF-05 Live Grounding)
  app.post('/api/gemini/vendor-search', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { query, category, city, budgetInr, guestCount } = req.body ?? {};
    const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 240) : '';
    const cleanCity = typeof city === 'string' && city.trim() ? city.trim().slice(0, 80) : 'Hyderabad';
    const rawCat = typeof category === 'string' && category !== 'All' ? category : 'Interior Design';
    const fallbackCategory = normalizeCategory(rawCat, 'Interior Design');

    if (!cleanQuery && (!category || category === 'All')) {
      res.status(400).json({ error: 'Enter a vendor search query or select a category.' });
      return;
    }

    const effectiveQuery = cleanQuery || `${fallbackCategory} vendors in ${cleanCity} with packages and INR pricing`;

    try {
      const searchPrompt = `Use Google Search right now to find 5 real, active ${fallbackCategory} vendors or studios in ${cleanCity}, India matching: "${effectiveQuery}".
Context: Target budget ~₹${Number(budgetInr || 1500000).toLocaleString('en-IN')}, guest count: ${Number(guestCount || 0) || 'N/A'}.

For each real vendor found in search results, gather their actual business name, neighborhood/area in ${cleanCity}, published or listed starting price in INR (integer number; use 0 if pricing is only on request and explain in priceNote), package name, rating (if listed), scope/capacity, services, inclusions, contact/website URL, and lead time.
Do NOT invent fake businesses. Only return real businesses found via Google Search.

Return ONLY a single JSON object (inside \`\`\`json ... \`\`\` fences) with this exact structure:
{
  "marketSummary": "2-sentence overview of real ${cleanCity} pricing benchmarks found via Google Search",
  "vendors": [
    {
      "name": "Real Business Name",
      "category": "${fallbackCategory}",
      "city": "${cleanCity}",
      "area": "Neighborhood",
      "startingPriceInr": 150000,
      "packageName": "Main Package or Service Tier",
      "rating": 4.7,
      "capacityOrScope": "e.g. Up to 300 guests or 2,500 sq ft turnkey",
      "services": ["Service 1", "Service 2", "Service 3"],
      "inclusions": ["Inclusion 1", "Inclusion 2"],
      "leadTime": "e.g. 2-4 weeks notice",
      "phoneOrContact": "Public phone or website domain if listed",
      "sourceUrl": "https://...",
      "sourceTitle": "Website or directory name",
      "priceNote": "e.g. Starting price listed on WedMeGood / official website"
    }
  ]
}`;

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: searchPrompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const sources = extractCitationSources(interaction as { steps?: unknown[] });
      let parsed = extractGroundedJson<{ marketSummary?: string; vendors?: unknown[] }>(
        interaction.output_text || ''
      );

      // If grounded prose was returned without clean JSON, run a fast local structuring pass
      if (!parsed || !Array.isArray(parsed.vendors)) {
        const structureTurn = await ai.interactions.create({
          model: MODEL_PRIMARY,
          input: `Convert these Google Search vendor findings into structured JSON without inventing new vendors:\n\n${(
            interaction.output_text || ''
          ).slice(0, 9000)}`,
          generation_config: { thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                marketSummary: { type: 'string' },
                vendors: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      category: { type: 'string' },
                      city: { type: 'string' },
                      area: { type: 'string' },
                      startingPriceInr: { type: 'number' },
                      packageName: { type: 'string' },
                      rating: { type: 'number' },
                      capacityOrScope: { type: 'string' },
                      services: { type: 'array', items: { type: 'string' } },
                      inclusions: { type: 'array', items: { type: 'string' } },
                      leadTime: { type: 'string' },
                      phoneOrContact: { type: 'string' },
                      sourceUrl: { type: 'string' },
                      sourceTitle: { type: 'string' },
                      priceNote: { type: 'string' },
                    },
                    required: ['name', 'area', 'startingPriceInr', 'packageName'],
                  },
                },
              },
              required: ['marketSummary', 'vendors'],
            },
          },
          store: false,
        });
        parsed = extractGroundedJson(structureTurn.output_text || '');
      }

      const vendors = normalizeSearchedVendors(
        parsed?.vendors ?? [],
        cleanCity,
        fallbackCategory,
        sources
      );

      const mergedSources = deduplicateSources([
        ...sources,
        ...vendors
          .filter((v) => v.sourceUrl)
          .map((v) => ({ url: v.sourceUrl, title: v.sourceTitle || v.name })),
      ]);

      res.json({
        searchedQuery: effectiveQuery,
        searchedAt: new Date().toISOString(),
        marketSummary:
          parsed?.marketSummary ||
          `Found ${vendors.length} live ${fallbackCategory} listings in ${cleanCity} via Google Search.`,
        vendors,
        sources: mergedSources,
      });
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // Live Google Search & URL Context Quotation Fetcher (NF-10 Live Grounding)
  app.post('/api/gemini/fetch-vendor-quote', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { vendorName, category, city, sourceUrl, scopeNotes } = req.body ?? {};
    const cleanName = typeof vendorName === 'string' ? vendorName.trim().slice(0, 160) : '';
    const safeUrl = sanitizeHttpUrl(sourceUrl);
    const cleanCity = typeof city === 'string' && city.trim() ? city.trim().slice(0, 80) : 'Hyderabad';

    if (!cleanName && !safeUrl) {
      res.status(400).json({ error: 'Provide a vendor name or a valid https:// vendor listing URL.' });
      return;
    }

    try {
      const prompt = `Search Google${safeUrl ? ` and read ${safeUrl}` : ''} to find publicly listed packages, starting rates, per-plate / per-sq-ft pricing, GST norms, inclusions, and exclusions in INR (₹) for:
Vendor: ${cleanName || 'Vendor at provided URL'}
Category: ${String(category || 'Event / Interior Service')}
City: ${cleanCity}, India
${safeUrl ? `Reference URL: ${safeUrl}` : ''}
${typeof scopeNotes === 'string' && scopeNotes.trim() ? `Project Scope: ${scopeNotes.trim().slice(0, 400)}` : ''}

Build an itemized INR quotation breakdown grounded strictly in publicly listed pricing from Google Search / the vendor's listing. Clearly distinguish published rates from standard Indian GST (18% unless otherwise stated) in pricingDisclaimer.

Return ONLY a single JSON object (inside \`\`\`json ... \`\`\` fences):
{
  "vendorName": "Exact Vendor Name",
  "documentType": "Live Google Search Pricing & Package Breakdown",
  "currency": "INR",
  "subtotalInr": 180000,
  "taxInr": 32400,
  "totalInr": 212400,
  "lineItems": [
    { "description": "Package / Service Line Item", "quantity": "e.g. 1 Package or 100 Plates", "amountInr": 180000 }
  ],
  "inclusions": ["Listed inclusion 1", "Listed inclusion 2"],
  "exclusions": ["Listed exclusion or standard extra"],
  "savingsNotes": ["Practical negotiation or booking tip based on listed terms"],
  "pricingDisclaimer": "Clear note stating which figures came from public listings vs estimated GST/scope."
}`;

      const tools: Array<{ type: 'google_search' } | { type: 'url_context' }> = safeUrl
        ? [{ type: 'google_search' }, { type: 'url_context' }]
        : [{ type: 'google_search' }];

      const interaction = await ai.interactions.create({
        model: MODEL_PRIMARY,
        input: prompt,
        tools,
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const sources = extractCitationSources(interaction as { steps?: unknown[] });
      if (safeUrl && !sources.some((s) => s.url === safeUrl)) {
        sources.unshift({ url: safeUrl, title: cleanName || new URL(safeUrl).hostname });
      }

      let parsed = extractGroundedJson<Record<string, unknown>>(interaction.output_text || '');
      if (!parsed || !Array.isArray(parsed.lineItems)) {
        const structureTurn = await ai.interactions.create({
          model: MODEL_PRIMARY,
          input: `Extract structured INR quotation JSON from these Google Search findings:\n\n${(
            interaction.output_text || ''
          ).slice(0, 9000)}`,
          generation_config: { thinking_level: 'minimal' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                vendorName: { type: 'string' },
                documentType: { type: 'string' },
                currency: { type: 'string' },
                subtotalInr: { type: 'number' },
                taxInr: { type: 'number' },
                totalInr: { type: 'number' },
                lineItems: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      description: { type: 'string' },
                      quantity: { type: 'string' },
                      amountInr: { type: 'number' },
                    },
                    required: ['description', 'quantity', 'amountInr'],
                  },
                },
                inclusions: { type: 'array', items: { type: 'string' } },
                exclusions: { type: 'array', items: { type: 'string' } },
                savingsNotes: { type: 'array', items: { type: 'string' } },
                pricingDisclaimer: { type: 'string' },
              },
              required: ['vendorName', 'subtotalInr', 'taxInr', 'totalInr', 'lineItems'],
            },
          },
          store: false,
        });
        parsed = extractGroundedJson<Record<string, unknown>>(structureTurn.output_text || '');
      }

      const normalized = normalizeWebQuotation(parsed, cleanName || 'Web Vendor', sources);
      res.json(normalized);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // =========================================================================
  // AUTONOMOUS MARKET INTELLIGENCE & PROCUREMENT ENGINE API ROUTES
  // =========================================================================

  // 1. Natural Language Procurement Assistant & Function-Calling Agent (Quick / Deep / Agent)
  app.post('/api/procurement/agent', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { prompt, mode, projectContext, history, maxBudgetOverrideInr, senderName } = req.body ?? {};
    if (typeof prompt !== 'string' || prompt.trim().length < 3 || prompt.length > 2000) {
      res.status(400).json({ error: 'Enter a procurement request (3–2000 characters).' });
      return;
    }

    const safeMode: ResearchMode =
      mode === 'quick' || mode === 'deep' || mode === 'agent' ? mode : 'deep';

    try {
      const result = await runProcurementAgent(ai, {
        prompt: prompt.trim(),
        mode: safeMode,
        projectContext: {
          name: String(projectContext?.name || 'Residence 1802'),
          type: String(projectContext?.type || 'Residential Interior Design'),
          location: String(projectContext?.location || 'Hyderabad, India'),
          totalBudgetInr: Math.max(0, Number(projectContext?.totalBudgetInr) || 2850000),
          remainingBudgetInr: Number(projectContext?.remainingBudgetInr) || undefined,
          stylePreference:
            typeof projectContext?.stylePreference === 'string'
              ? projectContext.stylePreference
              : undefined,
          shortlistedNames: Array.isArray(projectContext?.shortlistedNames)
            ? projectContext.shortlistedNames.map(String).slice(0, 12)
            : [],
        },
        history: Array.isArray(history) ? history.slice(-6) : [],
        maxBudgetOverrideInr:
          Number(maxBudgetOverrideInr) > 0 ? Math.round(Number(maxBudgetOverrideInr)) : undefined,
        senderName: typeof senderName === 'string' ? senderName.trim().slice(0, 80) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // 2. Live Product Search (also powers 3D Studio -> Shop Real Products)
  app.post('/api/procurement/search-products', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { query, category, city, maxBudgetInr, deep } = req.body ?? {};
    if (typeof query !== 'string' || query.trim().length < 2) {
      res.status(400).json({ error: 'Provide a product search query.' });
      return;
    }
    try {
      const result = await searchProductsLive(ai, {
        query: query.trim().slice(0, 400),
        category: typeof category === 'string' ? category : undefined,
        city: typeof city === 'string' && city.trim() ? city.trim() : 'Hyderabad, India',
        maxBudgetInr: Number(maxBudgetInr) > 0 ? Math.round(Number(maxBudgetInr)) : undefined,
        deep: Boolean(deep),
      });
      res.json(result);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // 3. Cross-Retailer Exact Model Comparison
  app.post('/api/procurement/compare-retailers', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { productName, brand, modelNumber, city, retailers } = req.body ?? {};
    if (typeof productName !== 'string' || !productName.trim()) {
      res.status(400).json({ error: 'Provide a productName and modelNumber to compare.' });
      return;
    }
    try {
      const result = await searchRetailersForModel(ai, {
        productName: productName.trim().slice(0, 200),
        brand: typeof brand === 'string' ? brand.trim().slice(0, 80) : undefined,
        modelNumber: String(modelNumber || productName).trim().slice(0, 120),
        city: typeof city === 'string' && city.trim() ? city.trim() : 'Hyderabad, India',
        retailers: Array.isArray(retailers) ? retailers.map(String).slice(0, 10) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // 4. Safe Public Retailer Page Verification (SSRF-guarded + URL Context)
  app.post('/api/procurement/verify-page', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { url, expectedModelNumber, retailerName } = req.body ?? {};
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'Provide a valid public http/https retailer URL.' });
      return;
    }
    try {
      const result = await retrieveAndVerifyProductPage(ai, {
        url: url.trim(),
        expectedModelNumber:
          typeof expectedModelNumber === 'string' ? expectedModelNumber.trim() : undefined,
        retailerName: typeof retailerName === 'string' ? retailerName.trim() : undefined,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to verify URL';
      if (/Blocked unsafe/i.test(message)) {
        res.status(400).json({ error: message });
        return;
      }
      handleGeminiError(res, err);
    }
  });

  // 5. Local Authorized Dealer & Showroom Discovery (Google Maps Grounding)
  app.post('/api/procurement/local-vendors', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { query, city, areaOrPin, category } = req.body ?? {};
    if (typeof query !== 'string' || query.trim().length < 2) {
      res.status(400).json({ error: 'Enter what kind of dealer or vendor you want to find.' });
      return;
    }
    try {
      const result = await discoverLocalVendorsMaps(ai, {
        query: query.trim().slice(0, 240),
        city: typeof city === 'string' && city.trim() ? city.trim() : 'Hyderabad',
        areaOrPin: typeof areaOrPin === 'string' ? areaOrPin.trim().slice(0, 80) : undefined,
        category: typeof category === 'string' ? category.trim().slice(0, 80) : undefined,
      });
      res.json(result);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // 6. Multi-Tier Budget Scenario Generator
  app.post('/api/procurement/budget-scenarios', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { project, totalBudgetInr, preferredBrands, focusNote, preserveConfirmed } = req.body ?? {};
    try {
      const result = await generateLiveBudgetScenarios(ai, {
        project: project && typeof project === 'object' ? project : {},
        totalBudgetInr: Math.max(100000, Number(totalBudgetInr) || 1500000),
        preferredBrands: Array.isArray(preferredBrands) ? preferredBrands.map(String) : [],
        focusNote: typeof focusNote === 'string' ? focusNote.slice(0, 600) : undefined,
        preserveConfirmed: preserveConfirmed !== false,
      });
      res.json(result);
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  // 7. Deterministic Constraint-Based Budget Optimizer
  app.post('/api/procurement/optimize-budget', (req: Request, res: Response) => {
    const { lines, constraints } = req.body ?? {};
    if (!Array.isArray(lines) || !constraints || typeof constraints !== 'object') {
      res.status(400).json({ error: 'Provide budget lines and constraint configuration.' });
      return;
    }
    const result = optimizeBudgetLinesWithConstraints(lines, {
      totalBudgetInr: Math.max(0, Number(constraints.totalBudgetInr) || 1500000),
      contingencyPercent: Math.max(0, Math.min(25, Number(constraints.contingencyPercent) || 5)),
      preferredBrands: Array.isArray(constraints.preferredBrands)
        ? constraints.preferredBrands.map(String)
        : [],
      priorityCategories: Array.isArray(constraints.priorityCategories)
        ? constraints.priorityCategories.map(String)
        : [],
      categoryCaps:
        constraints.categoryCaps && typeof constraints.categoryCaps === 'object'
          ? constraints.categoryCaps
          : {},
      preserveConfirmed: constraints.preserveConfirmed !== false,
    });
    res.json(result);
  });

  // 8. RFQ & AI Negotiation Email Drafters (Privacy-safe, never auto-sending)
  app.post('/api/procurement/draft-rfq', (req: Request, res: Response) => {
    const {
      vendorName,
      productOrScope,
      modelNumber,
      location,
      projectName,
      targetDate,
      quantity,
      senderName,
      maxBudgetInr,
      includeMaxBudget,
    } = req.body ?? {};
    if (!vendorName || !productOrScope) {
      res.status(400).json({ error: 'Vendor name and product/scope are required.' });
      return;
    }
    const draft = buildRfqEmailDraft({
      vendorName: String(vendorName),
      productOrScope: String(productOrScope),
      modelNumber: typeof modelNumber === 'string' ? modelNumber : undefined,
      location: String(location || 'Hyderabad, India'),
      projectName: String(projectName || 'Residence 1802'),
      targetDate: typeof targetDate === 'string' ? targetDate : undefined,
      quantity: typeof quantity === 'string' ? quantity : undefined,
      senderName: String(senderName || 'Project Owner'),
      maxBudgetInr: Number(maxBudgetInr) || undefined,
      includeMaxBudget: Boolean(includeMaxBudget),
    });
    res.json(draft);
  });

  // Dedicated Gemini Google Search + URL Context Price Compare & Best-Pick endpoint
  app.post('/api/gemini/price-compare', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Live Gemini price search requires GEMINI_API_KEY configured in server secrets.',
      });
      return;
    }

    const { query, city, maxBudgetInr, priority, manualUrls } = req.body ?? {};
    const cleanQuery = typeof query === 'string' ? query.trim() : '';
    if (cleanQuery.length < 2) {
      res.status(400).json({ error: 'Please enter a product or service to compare.' });
      return;
    }

    const allowedPriorities = new Set([
      'best_value',
      'lowest_price',
      'quality_warranty',
      'fastest_delivery',
    ]);
    const safePriority = allowedPriorities.has(String(priority))
      ? (String(priority) as 'best_value' | 'lowest_price' | 'quality_warranty' | 'fastest_delivery')
      : 'best_value';

    try {
      const report = await runGeminiPriceCompare(ai, {
        query: cleanQuery,
        city: typeof city === 'string' && city.trim() ? city.trim() : 'Hyderabad',
        maxBudgetInr: Number(maxBudgetInr) > 0 ? Number(maxBudgetInr) : null,
        priority: safePriority,
        manualUrls: Array.isArray(manualUrls)
          ? manualUrls.filter((u): u is string => typeof u === 'string').slice(0, 3)
          : [],
      });
      res.json(report);
    } catch (err) {
      console.error('Gemini price-compare error:', err);
      res.status(502).json({
        error:
          err instanceof Error
            ? `Live Google Search price comparison failed: ${err.message}`
            : 'Live Google Search price comparison failed. Please try again.',
      });
    }
  });

  app.post('/api/procurement/draft-negotiation', (req: Request, res: Response) => {
    const {
      vendorName,
      productOrScope,
      currentQuoteInr,
      competingReference,
      askPackageDiscount,
      askExtendedWarranty,
      askFreeInstallation,
      senderName,
    } = req.body ?? {};
    if (!vendorName || !productOrScope || !(Number(currentQuoteInr) > 0)) {
      res.status(400).json({ error: 'Vendor name, product/scope, and currentQuoteInr are required.' });
      return;
    }
    const draft = buildNegotiationEmailDraft({
      vendorName: String(vendorName),
      productOrScope: String(productOrScope),
      currentQuoteInr: Math.round(Number(currentQuoteInr)),
      competingReference:
        competingReference && Number(competingReference.priceInr) > 0
          ? {
              retailerOrVendor: String(competingReference.retailerOrVendor || 'Verified Retailer'),
              priceInr: Math.round(Number(competingReference.priceInr)),
            }
          : undefined,
      askPackageDiscount: Boolean(askPackageDiscount),
      askExtendedWarranty: Boolean(askExtendedWarranty),
      askFreeInstallation: Boolean(askFreeInstallation),
      senderName: String(senderName || 'Project Owner'),
    });
    res.json(draft);
  });

  // 9. Manual Live Price Refresh for Watchlist Item
  app.post('/api/procurement/refresh-watch', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
      return;
    }
    const { productName, brand, modelNumber, city } = req.body ?? {};
    if (!productName && !modelNumber) {
      res.status(400).json({ error: 'Provide productName or modelNumber to refresh.' });
      return;
    }
    try {
      const comparison = await searchRetailersForModel(ai, {
        productName: String(productName || modelNumber),
        brand: typeof brand === 'string' ? brand : undefined,
        modelNumber: String(modelNumber || productName),
        city: typeof city === 'string' ? city : 'Hyderabad, India',
      });
      const lowestOffer = comparison.offers.find((o) => o.id === comparison.comparison.lowestOfferId);
      res.json({
        lowestPriceInr: comparison.comparison.lowestPriceInr,
        bestRetailer: lowestOffer?.retailer || 'No verified listing found',
        provenance: lowestOffer?.provenance || 'Price unavailable',
        sourceUrl: lowestOffer?.sourceUrl,
        checkedAt: comparison.searchedAt,
        offers: comparison.offers,
      });
    } catch (err) {
      handleGeminiError(res, err);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NestFlow AI server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start NestFlow AI server:', err);
  process.exit(1);
});
