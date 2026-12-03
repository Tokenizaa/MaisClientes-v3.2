import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  PlaceRecord,
  WebEvidence,
  WebIntelligenceRecord,
  WebIntelligenceStatus,
  WebScoreBreakdown,
  EvidenceConfidence,
} from '../shared/types.js';

// Social networks, directories, and marketplaces that must not be treated as institutional websites
const NON_INSTITUTIONAL_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'linkedin.com',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
  't.me',
  'telegram.me',
  'mercadolivre.com.br',
  'mercadolibre.com',
  'ifood.com.br',
  'rappi.com.br',
  'shopee.com.br',
  'americanas.com.br',
  'magazineluiza.com.br',
  'guiafacil.com',
  'apontador.com.br',
  'telelistas.net',
  'google.com',
  'linktr.ee',
  'beacons.ai',
  'bio.link',
  'allmylinks.com',
  'maps.google.com',
];

export function isSocialOrDirectoryUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    const host = parsed.hostname.toLowerCase();
    return NON_INSTITUTIONAL_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return true;
  }
}

export function normalizeWebsiteUrl(rawUrl: string): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return null;
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export interface ExtractedPageContent {
  url: string;
  title: string;
  description: string;
  headings: string[];
  mainText: string;
  detectedTech: string[];
  hasEcommerce: boolean;
  hasOnlineBooking: boolean;
  supportChannels: string[];
  subLinks: string[];
}

export interface WebsiteScrapeResult {
  isAccessible: boolean;
  status: WebIntelligenceStatus;
  statusMessage: string;
  resolvedUrl?: string;
  homePage?: ExtractedPageContent;
  subPages?: ExtractedPageContent[];
}

const COMMON_BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
  Pragma: 'no-cache',
};

async function fetchPage(targetUrl: string, timeoutMs = 8000): Promise<{ html: string; finalUrl: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: COMMON_BROWSER_HEADERS,
      redirect: 'follow',
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return null;
    }

    const html = await response.text();
    return { html, finalUrl: response.url || targetUrl };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parsePageHtml(url: string, html: string): ExtractedPageContent {
  const $ = cheerio.load(html);

  // Remove noise
  $('script, style, noscript, svg, iframe, canvas, form[action*="login"]').remove();

  const title = $('title').text().trim() || $('meta[property="og:title"]').attr('content') || '';
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const headings: string[] = [];
  $('h1, h2, h3').each((_, el) => {
    const text = $(el).text().replace(/\s+/g, ' ').trim();
    if (text.length > 2 && text.length < 140 && !headings.includes(text)) {
      headings.push(text);
    }
  });

  // Extract clean visible text
  const bodyText = $('body')
    .text()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 7000);

  // Detect tech / platforms
  const htmlLower = html.toLowerCase();
  const detectedTech: string[] = [];
  if (htmlLower.includes('woocommerce') || htmlLower.includes('wp-content')) detectedTech.push('WordPress/WooCommerce');
  if (htmlLower.includes('shopify') || htmlLower.includes('cdn.shopify.com')) detectedTech.push('Shopify');
  if (htmlLower.includes('vtex')) detectedTech.push('VTEX');
  if (htmlLower.includes('nuvemshop')) detectedTech.push('Nuvemshop');
  if (htmlLower.includes('tray.com.br') || htmlLower.includes('traycorp')) detectedTech.push('Tray Commerce');
  if (htmlLower.includes('rdstation') || htmlLower.includes('rd station')) detectedTech.push('RD Station');
  if (htmlLower.includes('hubspot')) detectedTech.push('HubSpot');
  if (htmlLower.includes('jivochat')) detectedTech.push('JivoChat');
  if (htmlLower.includes('zendesk')) detectedTech.push('Zendesk');
  if (htmlLower.includes('google-analytics') || htmlLower.includes('gtag') || htmlLower.includes('googletagmanager')) {
    detectedTech.push('Google Analytics/Tag Manager');
  }
  if (htmlLower.includes('mercadopago')) detectedTech.push('Mercado Pago');
  if (htmlLower.includes('pagseguro')) detectedTech.push('PagSeguro');

  // Detect e-commerce indicators
  const hasEcommerce =
    detectedTech.some((t) => ['Shopify', 'WooCommerce', 'VTEX', 'Nuvemshop', 'Tray Commerce'].includes(t)) ||
    $('a[href*="carrinho"], a[href*="cart"], a[href*="checkout"], button:contains("Comprar"), .preco, .price').length > 0;

  // Detect online booking / ordering
  const hasOnlineBooking =
    $('a[href*="agendar"], a[href*="reserva"], a[href*="booking"], a[href*="pedir"], a[href*="delivery"]').length > 0 ||
    /agende online|fazer reserva|faça sua reserva|peça online|faça seu pedido/i.test(bodyText);

  // Support channels
  const supportChannels: string[] = [];
  if (/whatsapp|wa\.me|api\.whatsapp/i.test(htmlLower)) supportChannels.push('WhatsApp');
  if (/mailto:/i.test(htmlLower)) supportChannels.push('E-mail Comercial');
  if (/tel:/i.test(htmlLower) || /\(\d{2}\)\s*\d{4,5}-\d{4}/.test(bodyText)) supportChannels.push('Telefone / Central');
  if (htmlLower.includes('jivo') || htmlLower.includes('chat') || htmlLower.includes('tawk')) supportChannels.push('Chat Online');
  if ($('form').length > 0 && /fale conosco|contato|mensagem/i.test(bodyText)) supportChannels.push('Formulário de Contato');

  // Extract internal links of interest
  const parsedHost = new URL(url).hostname;
  const subLinks: string[] = [];
  const linkKeywords = ['sobre', 'quem-somos', 'a-empresa', 'servicos', 'produtos', 'solucoes', 'unidades', 'lojas', 'cardapio', 'catalogo', 'contato'];

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
    try {
      const fullUrl = new URL(href, url);
      if (fullUrl.hostname === parsedHost && fullUrl.pathname !== '/') {
        const pathLower = fullUrl.pathname.toLowerCase();
        if (linkKeywords.some((k) => pathLower.includes(k))) {
          const normalized = `${fullUrl.origin}${fullUrl.pathname}`;
          if (!subLinks.includes(normalized) && subLinks.length < 4) {
            subLinks.push(normalized);
          }
        }
      }
    } catch {}
  });

  return {
    url,
    title,
    description,
    headings: headings.slice(0, 12),
    mainText: bodyText.slice(0, 4000),
    detectedTech,
    hasEcommerce,
    hasOnlineBooking,
    supportChannels,
    subLinks,
  };
}

export async function crawlCompanyWebsite(websiteUrl: string): Promise<WebsiteScrapeResult> {
  const normalized = normalizeWebsiteUrl(websiteUrl);
  if (!normalized) {
    return {
      isAccessible: false,
      status: 'site_unavailable',
      statusMessage: 'Endereço de website inválido ou não informado na ficha.',
    };
  }

  if (isSocialOrDirectoryUrl(normalized)) {
    return {
      isAccessible: false,
      status: 'site_unavailable',
      statusMessage: 'O endereço informado pertence a rede social ou diretório, não a um site institucional oficial.',
      resolvedUrl: normalized,
    };
  }

  // Fetch Homepage
  const homeResult = await fetchPage(normalized, 8500);
  if (!homeResult) {
    return {
      isAccessible: false,
      status: 'site_unavailable',
      statusMessage: 'Site institucional não respondeu no tempo limite ou bloqueou o acesso.',
      resolvedUrl: normalized,
    };
  }

  const homePage = parsePageHtml(homeResult.finalUrl, homeResult.html);

  // Fetch up to 2 high-value subpages (e.g. About, Services, Products)
  const subPages: ExtractedPageContent[] = [];
  const targetSubLinks = homePage.subLinks.slice(0, 2);

  for (const subLink of targetSubLinks) {
    const subRes = await fetchPage(subLink, 4500);
    if (subRes) {
      subPages.push(parsePageHtml(subRes.finalUrl, subRes.html));
    }
  }

  return {
    isAccessible: true,
    status: subPages.length > 0 ? 'completed' : 'partial',
    statusMessage: `Site acessado com sucesso (${homePage.title || 'Página inicial'}${subPages.length > 0 ? ` + ${subPages.length} subpáginas` : ''}).`,
    resolvedUrl: homeResult.finalUrl,
    homePage,
    subPages,
  };
}

// ============================================================================
// GEMINI / COMMERCIAL ANALYSIS ENGINE
// ============================================================================

const DIGITAL_MARKETING_PORTFOLIO_CONTEXT = `
Portfólio amplo de soluções digitais, presença online e marketing digital para empresas locais e regionais no Brasil:
1. Criação ou Redesign de Site Próprio & Landing Pages de Alta Conversão:
   - Escopo: Site institucional moderno e responsivo (mobile-first), páginas focadas em conversão (orçamento rápido, botão flutuante de WhatsApp, formulários), SEO local estruturado, certificado SSL, alta velocidade de carregamento e rastreamento (Google Analytics 4 / Tag Manager / Meta Pixel).
   - Ideal para: Empresas sem site próprio, empresas que usam apenas Instagram/Linktree/diretórios, ou sites desatualizados sem conversão nem SEO.
2. Otimização de Google Meu Negócio (Google Business Profile) & SEO Local:
   - Escopo: Preenchimento completo da ficha, descrição estratégica com palavras-chave da região, ensaio/curadoria de fotos e vídeos, categorização correta, link de agendamento/WhatsApp, postagens recorrentes, gestão e resposta profissional às avaliações e campanha ativa para gerar novas avaliações 5 estrelas.
   - Ideal para: Empresas com poucas avaliações, nota abaixo de 4.6, ficha sem descrição, poucas fotos, sem respostas a clientes ou mal posicionadas nas buscas locais do Google Maps.
3. Gestão de Tráfego Pago (Google Ads & Meta Ads):
   - Escopo: Campanhas no Google Ads (Rede de Pesquisa e Google Maps local) para captar clientes com intenção imediata de compra, anúncios no Instagram/Facebook (Meta Ads) geolocalizados por bairro/cidade e campanhas de remarketing.
   - Ideal para: Negócios locais que querem aumentar demanda previsível, lotar agenda ou vender mais na região.
4. Gestão de Redes Sociais, Conteúdo & Posicionamento Visual:
   - Escopo: Produção de conteúdo estratégico (Reels, carrosséis, fotos de produtos/serviços), padronização de identidade visual, vitrine digital no Instagram/Facebook/TikTok e integração entre redes sociais e site/WhatsApp.
   - Ideal para: Empresas sem redes sociais vinculadas na ficha, com presença digital fraca ou sem vitrine visual atrativa.
5. Automação de WhatsApp Business, Agendamento Online & CRM de Leads:
   - Escopo: Atendimento rápido via WhatsApp Business com mensagens automáticas/triagem, sistema de agendamento ou pedidos online direto (reduzindo dependência de marketplaces com comissão alta), funil de vendas e follow-up automatizado.
   - Ideal para: Clínicas, salões, oficinas, restaurantes, prestadores de serviço e comércios que perdem leads por demora no atendimento ou falta de agendamento online.
6. E-commerce, Catálogo Online & Soluções Digitais sob Medida:
   - Escopo: Loja virtual própria, cardápio digital com pedido direto, integração com meios de pagamento (Pix/cartão) e ferramentas de gestão comercial/CRM integradas ao canal digital.
   - Ideal para: Comércios, varejo, food service e distribuidoras que querem vender online com canal próprio e aumentar ticket médio.
`;

export async function generateWebIntelligence(
  place: PlaceRecord,
  scrapeResult: WebsiteScrapeResult
): Promise<WebIntelligenceRecord> {
  const now = new Date().toISOString();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  // Build text context from scrape result
  const hasSite = scrapeResult.isAccessible && Boolean(scrapeResult.homePage);
  const photoCount = place.photos ? place.photos.split('|').filter((p) => p.trim()).length : 0;
  const siteSummary = hasSite
    ? `
DADOS EXTRAÍDOS DO SITE OFICIAL (${scrapeResult.resolvedUrl}):
- Título da Página: ${scrapeResult.homePage?.title || 'N/A'}
- Meta Descrição: ${scrapeResult.homePage?.description || 'N/A'}
- Cabeçalhos Principais: ${scrapeResult.homePage?.headings.join(' | ') || 'N/A'}
- Tecnologias e Plataformas Detectadas: ${scrapeResult.homePage?.detectedTech.join(', ') || 'Nenhuma detectada abertamente'}
- Recursos de E-commerce: ${scrapeResult.homePage?.hasEcommerce ? 'Sim, possui loja/carrinho' : 'Não identificado'}
- Recursos de Agendamento/Reservas: ${scrapeResult.homePage?.hasOnlineBooking ? 'Sim, possui agendamento/pedidos online' : 'Não identificado'}
- Canais de Atendimento: ${scrapeResult.homePage?.supportChannels.join(', ') || 'Não especificados'}
- Trecho do Conteúdo Institucional:
${scrapeResult.homePage?.mainText.slice(0, 1800)}

${(scrapeResult.subPages || [])
  .map(
    (sub) => `
SUBPÁGINA CONSULTADA (${sub.url}):
- Título: ${sub.title}
- Cabeçalhos: ${sub.headings.join(' | ')}
- Conteúdo: ${sub.mainText.slice(0, 1200)}
`
  )
  .join('\n')}
`
    : `
SITE INSTITUCIONAL: ${scrapeResult.statusMessage}
Observação: A empresa NÃO possui site institucional acessível (ou usa apenas rede social/diretório). Isso representa uma oportunidade direta de oferecer criação de site próprio e landing page de conversão, além de otimização do Google Meu Negócio.
`;

  const mapsSummary = `
DADOS DA COLETA ORIGINAL (GOOGLE MAPS):
- Nome da Empresa: ${place.name}
- Categoria Principal: ${place.category || 'N/A'}
- Endereço Completo: ${place.address || 'N/A'}
- Cidade/Estado: ${place.city || 'N/A'} - ${place.state || 'N/A'} (Bairro: ${place.neighborhood || 'N/A'})
- Telefone: ${place.phone || 'N/A'}
- Website Informado: ${place.website || 'Nenhum'}
- Nota / Avaliações: ${place.rating || 'Sem nota'} (${place.review_count || '0'} avaliações)
- Quantidade de Fotos Capturadas: ${photoCount} (visíveis no Maps: ${place.visible_photos_count || 'N/A'})
- Faixa de Preço: ${place.price_range || 'N/A'}
- Status de Funcionamento: ${place.business_status || 'N/A'}
- Horários: ${place.opening_hours || 'N/A'}
- Serviços e Atributos: ${place.services_attributes || 'N/A'}
- Atributos Adicionais: ${place.additional_attributes || 'N/A'}
- Descrição da Ficha: ${place.description || 'Nenhuma descrição cadastrada na ficha'}
- Redes Sociais na Ficha: ${place.social_links || 'Nenhuma vinculada'}
- Link de Agendamento na Ficha: ${place.booking_url || 'Nenhum'}
- Destaques de Avaliações / Comentários: ${place.review_highlights || place.reviews?.slice(0, 600) || 'N/A'}
`;

  // Attempt Gemini API call if key is present
  if (apiKey) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = `
Você é um consultor sênior de inteligência comercial, marketing digital, presença web e vendas B2B para negócios locais.
Analise detalhadamente a empresa abaixo cruzando TODOS os dados raspados do Google Maps e do site institucional (quando existir) para identificar oportunidades concretas de vender serviços digitais e produtos para internet — como criação/redesign de site próprio, otimização do Google Meu Negócio, SEO local, tráfego pago (Google Ads / Meta Ads), redes sociais, automação de WhatsApp, agendamento online, catálogo/e-commerce próprio e gestão de reputação.

${DIGITAL_MARKETING_PORTFOLIO_CONTEXT}

${mapsSummary}

${siteSummary}

REGRAS DE CONFIABILIDADE E RIGOR:
- NUNCA invente faturamento, quantidade exata de funcionários ou intenção explícita de compra.
- Baseie cada oportunidade digital em lacunas REAIS observadas nos dados (ex: ausência de site próprio, falta de descrição no Google Meu Negócio, poucas fotos, poucas avaliações, falta de redes sociais vinculadas, ausência de agendamento online, ausência de Google Analytics/Tag Manager, ausência de botão de WhatsApp).
- Em commercial_opportunities e fit_points, liste oportunidades específicas e acionáveis de marketing digital, site próprio, Google Meu Negócio e aquisição online.
- Em seller_discovery_questions, gere perguntas consultivas prontas para o vendedor abordar o dono do negócio oferecendo serviços digitais.
- Em recommended_solution, recomende o pacote/serviço digital mais aderente (incluindo o segmento do cliente).
- Gere a resposta em formato JSON estrito conforme o schema.
`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              business_identity: {
                type: Type.OBJECT,
                properties: {
                  company_name: { type: Type.STRING },
                  presentation: { type: Type.STRING },
                  primary_activity: { type: Type.STRING },
                  segment: { type: Type.STRING },
                  subsegment: { type: Type.STRING },
                  products_services: { type: Type.ARRAY, items: { type: Type.STRING } },
                  target_audience: { type: Type.STRING },
                  geographic_reach: { type: Type.STRING },
                },
                required: ['company_name', 'presentation', 'primary_activity', 'segment', 'products_services', 'target_audience', 'geographic_reach'],
              },
              operational_structure: {
                type: Type.OBJECT,
                properties: {
                  unit_count_estimate: { type: Type.STRING },
                  has_ecommerce: { type: Type.BOOLEAN },
                  ecommerce_platform: { type: Type.STRING },
                  has_online_catalog: { type: Type.BOOLEAN },
                  has_booking_or_orders: { type: Type.BOOLEAN },
                  support_channels: { type: Type.ARRAY, items: { type: Type.STRING } },
                  is_multichannel: { type: Type.BOOLEAN },
                  operational_details: { type: Type.STRING },
                },
                required: ['has_ecommerce', 'has_online_catalog', 'has_booking_or_orders', 'support_channels', 'is_multichannel', 'operational_details'],
              },
              digital_maturity: {
                type: Type.OBJECT,
                properties: {
                  level: { type: Type.STRING },
                  detected_technologies: { type: Type.ARRAY, items: { type: Type.STRING } },
                  online_sales_capabilities: { type: Type.ARRAY, items: { type: Type.STRING } },
                  public_integrations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  digital_processes_summary: { type: Type.STRING },
                },
                required: ['level', 'detected_technologies', 'online_sales_capabilities', 'public_integrations', 'digital_processes_summary'],
              },
              opportunity_signals: {
                type: Type.OBJECT,
                properties: {
                  large_catalog: { type: Type.BOOLEAN },
                  multiple_units: { type: Type.BOOLEAN },
                  diversified_operation: { type: Type.BOOLEAN },
                  integration_demand: { type: Type.BOOLEAN },
                  administrative_control_need: { type: Type.BOOLEAN },
                  opportunity_areas: { type: Type.ARRAY, items: { type: Type.STRING } },
                  observations: { type: Type.STRING },
                },
                required: ['large_catalog', 'multiple_units', 'diversified_operation', 'integration_demand', 'administrative_control_need', 'opportunity_areas', 'observations'],
              },
              commercial_analysis: {
                type: Type.OBJECT,
                properties: {
                  executive_summary: { type: Type.STRING },
                  key_operational_traits: { type: Type.ARRAY, items: { type: Type.STRING } },
                  digital_maturity_summary: { type: Type.STRING },
                  fit_points: { type: Type.ARRAY, items: { type: Type.STRING } },
                  limber_fit_points: { type: Type.ARRAY, items: { type: Type.STRING } },
                  commercial_opportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
                  information_gaps: { type: Type.ARRAY, items: { type: Type.STRING } },
                  seller_discovery_questions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  recommended_solution: { type: Type.STRING },
                  recommended_limber_solution: { type: Type.STRING },
                  solution_justification: { type: Type.STRING },
                },
                required: ['executive_summary', 'key_operational_traits', 'digital_maturity_summary', 'commercial_opportunities', 'information_gaps', 'seller_discovery_questions', 'solution_justification'],
              },
              scores: {
                type: Type.OBJECT,
                properties: {
                  adherence_segment: { type: Type.NUMBER },
                  management_compatibility: { type: Type.NUMBER },
                  operational_complexity: { type: Type.NUMBER },
                  digital_maturity: { type: Type.NUMBER },
                  commercial_potential: { type: Type.NUMBER },
                  evidence_reliability: { type: Type.NUMBER },
                  overall_score: { type: Type.NUMBER },
                  qualification_tier: { type: Type.STRING },
                  score_explanation: { type: Type.STRING },
                },
                required: ['adherence_segment', 'management_compatibility', 'operational_complexity', 'digital_maturity', 'commercial_potential', 'evidence_reliability', 'overall_score', 'qualification_tier', 'score_explanation'],
              },
              evidences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    url: { type: Type.STRING },
                    info: { type: Type.STRING },
                    evidence_type: { type: Type.STRING },
                    confidence: { type: Type.STRING },
                  },
                  required: ['info', 'evidence_type', 'confidence'],
                },
              },
            },
            required: ['business_identity', 'operational_structure', 'digital_maturity', 'opportunity_signals', 'commercial_analysis', 'scores', 'evidences'],
          },
        },
      });

      const parsedJson = JSON.parse(response.text || '{}');
      if (parsedJson && parsedJson.business_identity && parsedJson.scores) {
        // Normalize evidences
        const normalizedEvidences: WebEvidence[] = (parsedJson.evidences || []).map((e: any) => ({
          url: e.url || scrapeResult.resolvedUrl || place.maps_url,
          info: String(e.info || ''),
          evidence_type: String(e.evidence_type || 'Geral'),
          confidence: (['confirmado_no_site', 'dados_coleta', 'inferencia_comercial', 'nao_identificado'].includes(e.confidence)
            ? e.confidence
            : hasSite
            ? 'confirmado_no_site'
            : 'dados_coleta') as EvidenceConfidence,
          extracted_at: now,
        }));

        // Normalize tier
        const overallScore = Math.min(100, Math.max(0, Math.round(Number(parsedJson.scores.overall_score) || 70)));
        const tier: 'A+' | 'A' | 'B' | 'C' =
          overallScore >= 85 ? 'A+' : overallScore >= 70 ? 'A' : overallScore >= 50 ? 'B' : 'C';

        const finalStatus: WebIntelligenceStatus = !hasSite
          ? 'site_unavailable'
          : scrapeResult.status === 'completed'
          ? 'completed'
          : 'partial';

        return {
          place_id: place.id,
          place_name: place.name,
          website_url: place.website || undefined,
          resolved_url: scrapeResult.resolvedUrl,
          status: finalStatus,
          status_message: scrapeResult.statusMessage,
          is_official_website: hasSite,
          business_identity: parsedJson.business_identity,
          operational_structure: parsedJson.operational_structure,
          digital_maturity: {
            ...parsedJson.digital_maturity,
            level: (['Baixa', 'Média', 'Alta'].includes(parsedJson.digital_maturity?.level)
              ? parsedJson.digital_maturity.level
              : 'Média') as 'Baixa' | 'Média' | 'Alta',
          },
          opportunity_signals: parsedJson.opportunity_signals,
          commercial_analysis: {
            ...parsedJson.commercial_analysis,
            fit_points: parsedJson.commercial_analysis?.fit_points || parsedJson.commercial_analysis?.limber_fit_points || [],
            limber_fit_points: parsedJson.commercial_analysis?.fit_points || parsedJson.commercial_analysis?.limber_fit_points || [],
            recommended_solution: parsedJson.commercial_analysis?.recommended_solution || parsedJson.commercial_analysis?.recommended_limber_solution || 'ERP Integrado de Gestão Comercial',
            recommended_limber_solution: parsedJson.commercial_analysis?.recommended_solution || parsedJson.commercial_analysis?.recommended_limber_solution || 'ERP Integrado de Gestão Comercial',
          },
          scores: {
            ...parsedJson.scores,
            overall_score: overallScore,
            qualification_tier: tier,
          },
          evidences: normalizedEvidences,
          analyzed_at: now,
        };
      }
    } catch (genAiError) {
      console.warn('[WebIntelligence] Falha ao processar com Gemini SDK, acionando motor heurístico:', genAiError);
    }
  }

  // ==========================================================================
  // HEURISTIC INTELLIGENCE ENGINE (Fallback resiliente e sem falha)
  // ==========================================================================
  return generateHeuristicIntelligence(place, scrapeResult, now);
}

function generateHeuristicIntelligence(
  place: PlaceRecord,
  scrapeResult: WebsiteScrapeResult,
  now: string
): WebIntelligenceRecord {
  const hasSite = scrapeResult.isAccessible && Boolean(scrapeResult.homePage);
  const cat = (place.category || '').toLowerCase();
  const name = place.name;
  const home = scrapeResult.homePage;
  const reviewCountNum = parseInt(String(place.review_count || '0').replace(/\D/g, ''), 10) || 0;
  const ratingNum = parseFloat(String(place.rating || '0').replace(',', '.')) || 0;
  const photoCount = place.photos ? place.photos.split('|').filter((p) => p.trim()).length : 0;
  const hasDescription = Boolean(place.description && place.description.trim().length > 15);
  const hasSocialLinks = Boolean(place.social_links && place.social_links.trim().length > 4);
  const hasBooking = Boolean(home?.hasOnlineBooking || place.booking_url);
  const hasEcommerce = Boolean(home?.hasEcommerce);
  const detectedTech = home?.detectedTech || [];
  const hasAnalytics = detectedTech.some((t) => /analytics|tag manager|pixel/i.test(t));
  const hasWhatsAppOnSite = Boolean(home?.supportChannels.includes('WhatsApp'));

  // Segment identification
  let segment = 'Comércio e Serviços Locais';
  let segmentLabel = 'Negócios Locais';

  const isFood = /restaurante|bar|pizzaria|hamburgueria|café|lanchonete|bistrô|churrascaria|pastelaria|padaria|gastronomia/i.test(cat);
  const isRetail = /loja|roupas|calçados|vestuário|óptica|materiais de construção|conveniência|supermercado|mercado|comércio/i.test(cat);
  const isHealthBeauty = /clínica|médic|odonto|dentista|estética|salão|barbearia|fisioterapia|psicolog|laboratório|saúde|veterinária|pet shop/i.test(cat);
  const isService = /oficina|mecânica|auto|assistência|manutenção|advogad|contabil|imobili|engenharia|arquitet/i.test(cat);
  const isWholesale = /distribuidora|atacado|atacadista|fabricante|indústria/i.test(cat);
  const isTourism = /hotel|pousada|parque|turismo|passeio|atração|resort/i.test(cat);

  if (isFood) {
    segment = 'Alimentação & Food Service';
    segmentLabel = 'Food Service';
  } else if (isHealthBeauty) {
    segment = 'Saúde, Clínicas & Estética';
    segmentLabel = 'Saúde & Estética';
  } else if (isRetail) {
    segment = 'Varejo & Comércio';
    segmentLabel = 'Varejo';
  } else if (isService) {
    segment = 'Serviços Especializados';
    segmentLabel = 'Serviços';
  } else if (isWholesale) {
    segment = 'Atacado & Distribuição';
    segmentLabel = 'Atacado B2B';
  } else if (isTourism) {
    segment = 'Turismo, Hotelaria & Lazer';
    segmentLabel = 'Turismo & Lazer';
  }

  // Build concrete digital marketing & web presence opportunities from real scraped gaps
  const commercialOpportunities: string[] = [];
  const fitPoints: string[] = [];
  const opportunityAreas: string[] = [];
  const questions: string[] = [];

  if (!hasSite) {
    commercialOpportunities.push('Criação de Site Próprio Institucional + Landing Page de Alta Conversão (SEO local + botão WhatsApp)');
    fitPoints.push('Empresa não possui site próprio acessível — alta oportunidade para construir autoridade digital e captar clientes pelo Google');
    opportunityAreas.push('Criação de Site Próprio');
    questions.push('Hoje os clientes encontram vocês apenas pelo Google Maps/Instagram? Já pensaram em ter um site próprio focado em gerar contatos no WhatsApp?');
  } else {
    if (!hasAnalytics) {
      commercialOpportunities.push('Implantação de Rastreamento (Google Analytics 4, Tag Manager e Meta Pixel) + Otimização de Conversão no Site');
      fitPoints.push('Site ativo sem tags de mensuração detectadas — oportunidade de medir ROI e otimizar conversão');
      opportunityAreas.push('CRO & Analytics');
    }
    if (!hasWhatsAppOnSite) {
      commercialOpportunities.push('Redesign / Melhoria do Site com CTA direto para WhatsApp e formulário rápido de orçamento');
      opportunityAreas.push('Redesign & Conversão Web');
    }
  }

  if (!hasDescription || photoCount < 5 || reviewCountNum < 50 || (ratingNum > 0 && ratingNum < 4.5)) {
    const gmbGaps: string[] = [];
    if (!hasDescription) gmbGaps.push('sem descrição otimizada');
    if (photoCount < 5) gmbGaps.push(`poucas fotos (${photoCount})`);
    if (reviewCountNum < 50) gmbGaps.push(`volume baixo de avaliações (${reviewCountNum})`);
    if (ratingNum > 0 && ratingNum < 4.5) gmbGaps.push(`nota ${place.rating} com margem de melhoria`);

    commercialOpportunities.push(`Otimização completa do Google Meu Negócio (SEO Local, fotos, descrição e gestão de avaliações — gaps: ${gmbGaps.join(', ')})`);
    fitPoints.push(`Ficha no Google Maps com oportunidades claras de ranqueamento local (${gmbGaps.join(', ')})`);
    opportunityAreas.push('Otimização Google Meu Negócio');
    questions.push('Vocês fazem acompanhamento mensal do posicionamento da empresa nas buscas do Google Maps na sua região?');
  }

  if (!hasSocialLinks) {
    commercialOpportunities.push('Gestão de Redes Sociais & Integração de Vitrine Digital (Instagram / Facebook vinculados à ficha)');
    opportunityAreas.push('Redes Sociais & Conteúdo');
  }

  if (!hasBooking && (isHealthBeauty || isFood || isService || isTourism)) {
    commercialOpportunities.push(
      isFood
        ? 'Cardápio Digital com Pedido Direto pelo WhatsApp (reduzindo dependência de taxas de marketplaces)'
        : 'Sistema de Agendamento Online e Automação de Atendimento no WhatsApp Business'
    );
    opportunityAreas.push('Automação WhatsApp & Agendamento');
    questions.push(
      isFood
        ? 'Hoje a maior parte dos pedidos online vem por aplicativos com taxa ou vocês já têm canal próprio de pedido direto?'
        : 'Como os clientes agendam atendimento ou pedem orçamento hoje? Vocês perdem contatos por demora no WhatsApp?'
    );
  }

  commercialOpportunities.push(`Campanhas de Tráfego Pago Local (Google Ads + Meta Ads) segmentadas para ${place.city || 'a região'}`);
  fitPoints.push(`Potencial de escala de clientes na região de ${place.city || 'atuação'} via Google Ads (pesquisa local) e Instagram Ads`);
  opportunityAreas.push('Tráfego Pago (Google & Meta Ads)');
  questions.push('Vocês já investem em anúncios no Google ou Instagram para atrair novos clientes no bairro e na cidade?');
  questions.push('Qual serviço ou produto traz maior margem hoje e vocês gostariam de destacar mais na internet?');

  const recommendedSolution = !hasSite
    ? `Pacote Presença Digital Completa para ${segmentLabel} (Site Próprio + Otimização Google Meu Negócio + Tráfego Local)`
    : `Aceleração Digital para ${segmentLabel} (Otimização de Conversão Web + Google Meu Negócio + Tráfego Pago)`;

  const digitalLevel: 'Baixa' | 'Média' | 'Alta' = hasSite && (hasEcommerce || detectedTech.length >= 2)
    ? 'Alta'
    : hasSite || hasBooking || hasSocialLinks
    ? 'Média'
    : 'Baixa';

  // Scoring — higher commercial potential when there are clear digital gaps on an active business
  const adherence = isFood || isHealthBeauty || isRetail || isService || isWholesale || isTourism ? 90 : 80;
  const digitalOpportunityGapScore = (!hasSite ? 95 : 80) + (!hasDescription ? 3 : 0) + (!hasBooking ? 2 : 0);
  const compatibility = Math.min(98, digitalOpportunityGapScore);
  const complexity = reviewCountNum > 80 || hasEcommerce ? 85 : reviewCountNum > 20 ? 75 : 65;
  const maturity = digitalLevel === 'Alta' ? 88 : digitalLevel === 'Média' ? 68 : 42;
  const commercialPotential = Math.round(adherence * 0.3 + compatibility * 0.35 + complexity * 0.2 + (100 - maturity * 0.3) * 0.15);
  const reliability = hasSite ? 90 : 72;
  const overallScore = Math.min(98, Math.round((adherence + compatibility + complexity + commercialPotential) / 4));
  const tier: 'A+' | 'A' | 'B' | 'C' = overallScore >= 85 ? 'A+' : overallScore >= 70 ? 'A' : overallScore >= 50 ? 'B' : 'C';

  // Evidences
  const evidences: WebEvidence[] = [];
  if (hasSite && home) {
    evidences.push({
      url: home.url,
      info: `Site institucional ativo com título: "${home.title}" e meta descrição ${home.description ? 'preenchida' : 'ausente (oportunidade de SEO)'}.`,
      evidence_type: 'Cabeçalho e Metadados do Site',
      confidence: 'confirmado_no_site',
      extracted_at: now,
    });
    if (home.headings.length > 0) {
      evidences.push({
        url: home.url,
        info: `Seções e ofertas em destaque no site: ${home.headings.slice(0, 4).join(', ')}`,
        evidence_type: 'Estrutura de Conteúdo / Headings',
        confidence: 'confirmado_no_site',
        extracted_at: now,
      });
    }
    if (home.detectedTech.length > 0) {
      evidences.push({
        url: home.url,
        info: `Tecnologias públicas identificadas: ${home.detectedTech.join(', ')}`,
        evidence_type: 'Stack Digital Pública',
        confidence: 'confirmado_no_site',
        extracted_at: now,
      });
    }
  } else {
    evidences.push({
      url: place.maps_url,
      info: 'Nenhum site institucional oficial acessível vinculado à ficha — oportunidade direta de criação de site próprio e landing page.',
      evidence_type: 'Lacuna de Site Próprio',
      confidence: 'dados_coleta',
      extracted_at: now,
    });
  }

  evidences.push({
    url: place.maps_url,
    info: `Google Meu Negócio com nota ${place.rating || 'N/A'}, ${place.review_count || '0'} avaliações, ${photoCount} foto(s) capturada(s) e descrição ${hasDescription ? 'preenchida' : 'ausente'}.`,
    evidence_type: 'Diagnóstico Google Meu Negócio',
    confidence: 'dados_coleta',
    extracted_at: now,
  });

  if (place.address) {
    evidences.push({
      url: place.maps_url,
      info: `Localização física verificada: ${place.address} (${place.city || ''} - ${place.state || ''})`,
      evidence_type: 'Localização Física',
      confidence: 'dados_coleta',
      extracted_at: now,
    });
  }

  evidences.push({
    info: `Alto potencial para oferta de serviços digitais (${opportunityAreas.slice(0, 3).join(', ')}) no segmento ${segment}.`,
    evidence_type: 'Análise de Oportunidade Digital',
    confidence: 'inferencia_comercial',
    extracted_at: now,
  });

  const finalStatus: WebIntelligenceStatus = !hasSite
    ? 'site_unavailable'
    : scrapeResult.status === 'completed'
    ? 'completed'
    : 'partial';

  return {
    place_id: place.id,
    place_name: name,
    website_url: place.website || undefined,
    resolved_url: scrapeResult.resolvedUrl,
    status: finalStatus,
    status_message: scrapeResult.statusMessage,
    is_official_website: hasSite,
    business_identity: {
      company_name: name,
      presentation: home?.description || place.description || `${name} atua no segmento de ${place.category || 'comércio/serviços'} em ${place.city || 'sua região'}.`,
      primary_activity: place.category || 'Comércio e Serviços Especializados',
      segment,
      subsegment: place.category,
      products_services: home?.headings.slice(0, 5) || ['Atendimento presencial', place.category || 'Serviços locais'],
      target_audience: isWholesale ? 'Empresas e revendedores (B2B)' : 'Consumidores locais e região',
      geographic_reach: place.city ? `Atuação concentrada em ${place.city} e bairros próximos` : 'Local / Regional',
    },
    operational_structure: {
      unit_count_estimate: 'Unidade comercial identificada (confirmar filiais no contato)',
      has_ecommerce: hasEcommerce,
      ecommerce_platform: detectedTech.find((t) => /Commerce|Shopify|VTEX|Nuvemshop|Tray/i.test(t)),
      has_online_catalog: Boolean(home?.headings.some((h) => /cardápio|catálogo|produtos|loja/i.test(h))),
      has_booking_or_orders: hasBooking,
      support_channels: home?.supportChannels?.length ? home.supportChannels : (place.phone ? ['Telefone / WhatsApp'] : ['Atendimento Presencial']),
      is_multichannel: hasSite && (hasEcommerce || hasBooking || hasSocialLinks),
      operational_details: `Empresa ativa no Google Maps com ${place.phone ? 'telefone comercial visível' : 'sem telefone visível'} e ${hasSite ? 'site próprio ativo' : 'sem site institucional próprio'}.`,
    },
    digital_maturity: {
      level: digitalLevel,
      detected_technologies: detectedTech,
      online_sales_capabilities: [
        ...(hasEcommerce ? ['Loja / Catálogo Online'] : []),
        ...(hasBooking ? ['Agendamento / Pedidos Online'] : []),
        ...(hasWhatsAppOnSite ? ['Botão WhatsApp no Site'] : []),
        ...(!hasEcommerce && !hasBooking ? ['Captação manual / presencial'] : []),
      ],
      public_integrations: detectedTech.filter((t) => /Analytics|Tag Manager|RD Station|HubSpot|Pago|Seguro/i.test(t)),
      digital_processes_summary: hasSite
        ? `Possui site próprio (${scrapeResult.resolvedUrl}), mas apresenta espaço para otimização de conversão, SEO local e tráfego pago.`
        : `Presença digital restrita ao Google Maps${hasSocialLinks ? ' e redes sociais' : ''} — excelente oportunidade para estruturar site próprio e marketing digital.`,
    },
    opportunity_signals: {
      large_catalog: isRetail || isWholesale,
      multiple_units: false,
      diversified_operation: hasEcommerce || hasBooking,
      integration_demand: !hasBooking || !hasAnalytics,
      administrative_control_need: !hasSite || reviewCountNum < 50,
      opportunity_areas: opportunityAreas,
      observations: `Foram identificadas ${commercialOpportunities.length} oportunidades diretas de serviços digitais e marketing para aumentar visibilidade online e geração de leads.`,
    },
    commercial_analysis: {
      executive_summary: `${name} (${segment}) apresenta score comercial de ${overallScore}/100 para oferta de serviços digitais. ${!hasSite ? 'Por não possuir site próprio acessível, há oportunidade imediata para criação de site + otimização do Google Meu Negócio e captação via tráfego pago.' : 'Possui site ativo, com espaço claro para otimização de conversão, melhoria no Google Meu Negócio e aceleração via Google Ads / Meta Ads.'}`,
      key_operational_traits: [
        `Segmento: ${segment}`,
        `Google Meu Negócio: nota ${place.rating || 'N/A'} (${reviewCountNum} avaliações · ${photoCount} fotos)`,
        hasSite ? `Site oficial ativo (${scrapeResult.resolvedUrl})` : 'Sem site próprio — oportunidade de criação imediata',
        hasSocialLinks ? 'Possui redes sociais vinculadas na ficha' : 'Sem redes sociais vinculadas no Google Maps',
      ],
      digital_maturity_summary: `Maturidade digital ${digitalLevel}. ${!hasSite ? 'Sem site institucional próprio e dependente da busca orgânica básica no Maps.' : hasAnalytics ? 'Possui site com mensuração básica; pronto para escalar anúncios.' : 'Possui site, mas sem tags de rastreamento/conversão detectadas.'}`,
      fit_points: fitPoints,
      limber_fit_points: fitPoints,
      commercial_opportunities: commercialOpportunities,
      information_gaps: [
        'Se já investem atualmente em tráfego pago (Google Ads / Instagram Ads)',
        'Se possuem agência ou profissional interno cuidando do marketing digital',
        'Meta mensal de novos clientes e serviço carro-chefe de maior margem',
      ],
      seller_discovery_questions: questions,
      recommended_solution: recommendedSolution,
      recommended_limber_solution: recommendedSolution,
      solution_justification: `A oferta "${recommendedSolution}" ataca diretamente as lacunas digitais observadas na ficha do Google Maps e na presença web de ${name}, gerando mais contatos qualificados e posicionamento local.`,
    },
    scores: {
      adherence_segment: adherence,
      management_compatibility: compatibility,
      operational_complexity: complexity,
      digital_maturity: maturity,
      commercial_potential: commercialPotential,
      evidence_reliability: reliability,
      overall_score: overallScore,
      qualification_tier: tier,
      score_explanation: `Score ${overallScore}/100 calculado a partir das oportunidades digitais identificadas (site próprio, Google Meu Negócio, avaliações, redes sociais e potencial de tráfego local).`,
    },
    evidences,
    analyzed_at: now,
  };
}
