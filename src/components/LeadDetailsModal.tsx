import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Phone,
  MessageCircle,
  Globe,
  MapPin,
  Star,
  ExternalLink,
  Sparkles,
  Calendar,
  Clock,
  Building2,
  Check,
  Copy,
  CheckCircle2,
  Plus,
  Tag,
  ArrowRight,
  TrendingUp,
  Search,
  Code,
  Layers,
  HelpCircle,
  ShieldCheck,
  Image as ImageIcon,
  Video as VideoIcon,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  Share2,
  Accessibility,
  BarChart3,
  MessageSquare,
} from 'lucide-react';
import type {
  PlaceRecord,
  OpportunityRecord,
  OpportunityStage,
  ContactInteractionType,
  ContactInteractionOutcome,
} from '../shared/types';
import { apiFetch } from '../utils/api';

export const STAGE_CONFIG: Record<
  OpportunityStage,
  { label: string; badgeClass: string; borderClass: string; dotClass: string }
> = {
  lead: {
    label: '1. Lead Coletado',
    badgeClass: 'bg-slate-800 text-slate-300 border-slate-700',
    borderClass: 'border-slate-700',
    dotClass: 'bg-slate-400',
  },
  qualificacao: {
    label: '2. Qualificação Web',
    badgeClass: 'bg-blue-950/70 text-blue-300 border-blue-500/40',
    borderClass: 'border-blue-500/40',
    dotClass: 'bg-blue-400',
  },
  apresentacao: {
    label: '3. Demonstração Comercial',
    badgeClass: 'bg-indigo-950/70 text-indigo-300 border-indigo-500/40',
    borderClass: 'border-indigo-500/40',
    dotClass: 'bg-indigo-400',
  },
  proposta: {
    label: '4. Proposta Enviada',
    badgeClass: 'bg-amber-950/70 text-amber-300 border-amber-500/40',
    borderClass: 'border-amber-500/40',
    dotClass: 'bg-amber-400',
  },
  fechado: {
    label: '5. Fechado / Ganho',
    badgeClass: 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40',
    borderClass: 'border-emerald-500/40',
    dotClass: 'bg-emerald-400',
  },
  perdido: {
    label: 'Perdido',
    badgeClass: 'bg-rose-950/70 text-rose-300 border-rose-500/40',
    borderClass: 'border-rose-500/40',
    dotClass: 'bg-rose-400',
  },
};

export type LeadSheetTab =
  | 'resumo'
  | 'oportunidades'
  | 'digital'
  | 'empresa'
  | 'avaliacoes'
  | 'fotos'
  | 'pipeline'
  | 'brutos';

interface Props {
  place: PlaceRecord;
  initialTab?: LeadSheetTab;
  onClose: () => void;
  onOpportunityUpdated?: (opp: OpportunityRecord) => void;
  onPlaceUpdated?: (updated: PlaceRecord) => void;
  onGoToKanban?: () => void;
}

function safeJsonParse<T>(raw?: string | null): T | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return null;
  }
}

function parseUrlList(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = safeJsonParse<unknown[]>(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            return String(obj.url || obj.src || obj.thumbnail || '').trim();
          }
          return '';
        })
        .filter((u) => u.startsWith('http'));
    }
  }
  return trimmed
    .split(/[\n|,]+/)
    .map((item) => item.trim())
    .filter((u) => u.startsWith('http'));
}

interface ParsedReview {
  author?: string;
  author_name?: string;
  rating?: number | string;
  stars?: number | string;
  date?: string;
  relative_date?: string;
  published_at?: string;
  text?: string;
  comment?: string;
  owner_response?: string;
  response?: string;
}

export const LeadDetailsModal: React.FC<Props> = ({
  place,
  initialTab = 'resumo',
  onClose,
  onOpportunityUpdated,
  onPlaceUpdated,
  onGoToKanban,
}) => {
  const [activeTab, setActiveTab] = useState<LeadSheetTab>(initialTab);
  const [opportunity, setOpportunity] = useState<OpportunityRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Lightbox for full-size photo viewing
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Interaction logging form state
  const [isLogContactOpen, setIsLogContactOpen] = useState<boolean>(false);
  const [contactType, setContactType] = useState<ContactInteractionType>('ligacao');
  const [contactNotes, setContactNotes] = useState<string>('');
  const [contactOutcome, setContactOutcome] = useState<ContactInteractionOutcome>('sucesso');
  const [nextContactDate, setNextContactDate] = useState<string>('');
  const [nextActionInput, setNextActionInput] = useState<string>('');
  const [isSavingInteraction, setIsSavingInteraction] = useState<boolean>(false);

  // Editable deal value / notes state
  const [isEditingDeal, setIsEditingDeal] = useState<boolean>(false);
  const [dealValueInput, setDealValueInput] = useState<string>('');
  const [contactNameInput, setContactNameInput] = useState<string>('');
  const [assignedToInput, setAssignedToInput] = useState<string>('');

  // Raw fields search
  const [technicalSearch, setTechnicalSearch] = useState<string>('');

  // AI analyze trigger
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [place.id, initialTab]);

  const intel = place.web_intelligence;

  // Normalize phone for WhatsApp & Dialing
  const rawPhone = place.phone || '';
  const cleanPhoneDigits = useMemo(() => rawPhone.replace(/\D/g, ''), [rawPhone]);
  const hasValidPhone = cleanPhoneDigits.length >= 8;
  const whatsappUrl = useMemo(() => {
    if (!hasValidPhone) return null;
    const number = cleanPhoneDigits.startsWith('55') ? cleanPhoneDigits : `55${cleanPhoneDigits}`;
    return `https://wa.me/${number}`;
  }, [hasValidPhone, cleanPhoneDigits]);

  // Load existing opportunity for this place
  useEffect(() => {
    let isMounted = true;
    const fetchOpportunity = async () => {
      try {
        const res = await apiFetch(`/api/v1/opportunities/by-place/${place.id}`);
        if (res.ok) {
          const json = await res.json();
          if (isMounted && json.data) {
            setOpportunity(json.data);
            setDealValueInput(json.data.deal_value ? String(json.data.deal_value) : '');
            setContactNameInput(json.data.contact_name || '');
            setAssignedToInput(json.data.assigned_to || '');
          }
        }
      } catch (err) {
        console.error('Erro ao verificar oportunidade existente:', err);
      }
    };
    void fetchOpportunity();
    return () => {
      isMounted = false;
    };
  }, [place.id]);

  // Lock background scroll and allow Escape key to close lightbox or modal
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (lightboxIndex !== null) {
          setLightboxIndex(null);
        } else {
          onClose();
        }
      } else if (lightboxIndex !== null && event.key === 'ArrowRight') {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % Math.max(1, allPhotos.length)));
      } else if (lightboxIndex !== null && event.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + Math.max(1, allPhotos.length)) % Math.max(1, allPhotos.length)
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  });

  // Collect ALL scraped photos (from photos + media_items + logo_url, deduplicated)
  const allPhotos = useMemo(() => {
    const urls = new Set<string>();
    for (const u of parseUrlList(place.photos)) urls.add(u);
    const mediaItems = safeJsonParse<Array<{ type?: string; url?: string; thumbnail?: string; src?: string }>>(
      place.media_items
    );
    if (Array.isArray(mediaItems)) {
      for (const item of mediaItems) {
        if (!item) continue;
        const type = String(item.type || '').toLowerCase();
        if (type === 'video') continue;
        const candidate = (item.url || item.src || item.thumbnail || '').trim();
        if (candidate.startsWith('http')) urls.add(candidate);
      }
    }
    if (place.logo_url && place.logo_url.startsWith('http')) {
      urls.add(place.logo_url.trim());
    }
    return Array.from(urls);
  }, [place.photos, place.media_items, place.logo_url]);

  // Collect ALL scraped videos (from videos + media_items)
  const allVideos = useMemo(() => {
    const urls = new Set<string>();
    for (const u of parseUrlList(place.videos)) urls.add(u);
    const mediaItems = safeJsonParse<Array<{ type?: string; url?: string; src?: string }>>(place.media_items);
    if (Array.isArray(mediaItems)) {
      for (const item of mediaItems) {
        if (item && String(item.type || '').toLowerCase() === 'video') {
          const candidate = (item.url || item.src || '').trim();
          if (candidate) urls.add(candidate);
        }
      }
    }
    return Array.from(urls);
  }, [place.videos, place.media_items]);

  // Parse structured reviews, distribution, topics, highlights
  const parsedReviews = useMemo<ParsedReview[]>(() => {
    const parsed = safeJsonParse<ParsedReview[]>(place.reviews);
    return Array.isArray(parsed) ? parsed : [];
  }, [place.reviews]);

  const ratingDistribution = useMemo<Record<string, number>>(() => {
    const parsed = safeJsonParse<Record<string, number | string>>(place.rating_distribution);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (!Number.isNaN(n)) out[k] = n;
    }
    return out;
  }, [place.rating_distribution]);

  const reviewTopics = useMemo<Array<{ label: string; count?: number | string }>>(() => {
    const parsed = safeJsonParse<unknown[]>(place.review_topics);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => {
        if (typeof item === 'string') return { label: item };
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          return {
            label: String(obj.topic || obj.label || obj.name || '').trim(),
            count: obj.count as number | string | undefined,
          };
        }
        return { label: '' };
      })
      .filter((t) => Boolean(t.label));
  }, [place.review_topics]);

  const reviewHighlights = useMemo<string[]>(() => {
    const parsed = safeJsonParse<unknown[]>(place.review_highlights);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item : String((item as Record<string, unknown>)?.text || '')))
      .filter(Boolean);
  }, [place.review_highlights]);

  // Social links
  const socialLinks = useMemo(() => parseUrlList(place.social_links), [place.social_links]);

  // Attributes, additional attributes, accessibility, popular times
  const parsedAttributes = useMemo<string[]>(() => {
    const fromJson = safeJsonParse<string[]>(place.attributes);
    const list: string[] = Array.isArray(fromJson) ? fromJson.map(String) : [];
    if (place.services_attributes) {
      for (const part of place.services_attributes.split(/[|;\n]+/)) {
        const clean = part.trim();
        if (clean && !list.includes(clean)) list.push(clean);
      }
    }
    return list;
  }, [place.attributes, place.services_attributes]);

  const additionalAttributes = useMemo<Record<string, unknown>>(() => {
    const parsed = safeJsonParse<Record<string, unknown>>(place.additional_attributes);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  }, [place.additional_attributes]);

  const accessibilityAttributes = useMemo<string[]>(() => {
    const parsed = safeJsonParse<string[]>(place.accessibility_attributes);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }, [place.accessibility_attributes]);

  const popularTimes = useMemo<Record<string, unknown> | null>(() => {
    const parsed = safeJsonParse<Record<string, unknown>>(place.popular_times);
    return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
  }, [place.popular_times]);

  // All scraped fields for Raw tab
  const allFieldEntries = useMemo(() => {
    return Object.entries(place).filter(([key]) => key !== 'web_intelligence');
  }, [place]);

  const filteredFields = useMemo(() => {
    if (!technicalSearch.trim()) return allFieldEntries;
    const q = technicalSearch.toLowerCase();
    return allFieldEntries.filter(
      ([k, v]) => k.toLowerCase().includes(q) || String(v ?? '').toLowerCase().includes(q)
    );
  }, [allFieldEntries, technicalSearch]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleStageChange = async (newStage: OpportunityStage) => {
    try {
      if (opportunity) {
        const res = await apiFetch(`/api/v1/opportunities/${opportunity.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stage: newStage }),
        });
        if (res.ok) {
          const json = await res.json();
          setOpportunity(json.data);
          onOpportunityUpdated?.(json.data);
        }
      } else {
        const res = await apiFetch('/api/v1/opportunities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            placeId: place.id,
            stage: newStage,
            dealValue: 0,
            notes: intel?.commercial_analysis?.executive_summary || '',
            nextAction: intel?.commercial_analysis?.seller_discovery_questions?.[0]
              ? `Perguntar: ${intel.commercial_analysis.seller_discovery_questions[0]}`
              : 'Fazer primeiro contato de qualificação',
          }),
        });
        if (res.ok) {
          const json = await res.json();
          setOpportunity(json.data);
          onOpportunityUpdated?.(json.data);
        }
      }
    } catch (err) {
      console.error('Falha ao atualizar etapa comercial:', err);
    }
  };

  const handleSaveDealDetails = async () => {
    try {
      const dealValueNum = Number(dealValueInput) || 0;
      if (opportunity) {
        const res = await apiFetch(`/api/v1/opportunities/${opportunity.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deal_value: dealValueNum,
            contact_name: contactNameInput,
            assigned_to: assignedToInput,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          setOpportunity(json.data);
          onOpportunityUpdated?.(json.data);
          setIsEditingDeal(false);
        }
      } else {
        const res = await apiFetch('/api/v1/opportunities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            placeId: place.id,
            stage: 'qualificacao',
            dealValue: dealValueNum,
            contactName: contactNameInput,
            assignedTo: assignedToInput,
          }),
        });
        if (res.ok) {
          const json = await res.json();
          setOpportunity(json.data);
          onOpportunityUpdated?.(json.data);
          setIsEditingDeal(false);
        }
      }
    } catch (err) {
      console.error('Falha ao salvar detalhes comerciais:', err);
    }
  };

  const handleLogInteraction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactNotes.trim()) return;

    setIsSavingInteraction(true);
    try {
      let currentOppId = opportunity?.id;
      if (!currentOppId) {
        const createRes = await apiFetch('/api/v1/opportunities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ placeId: place.id, stage: 'qualificacao' }),
        });
        if (createRes.ok) {
          const json = await createRes.json();
          setOpportunity(json.data);
          onOpportunityUpdated?.(json.data);
          currentOppId = json.data.id;
        }
      }
      if (!currentOppId) throw new Error('Não foi possível inicializar a oportunidade.');

      const res = await apiFetch(`/api/v1/opportunities/${currentOppId}/interactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: contactType,
          notes: contactNotes,
          outcome: contactOutcome,
          next_contact_at: nextContactDate || undefined,
          next_action: nextActionInput || undefined,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setOpportunity(json.data);
        onOpportunityUpdated?.(json.data);
        setContactNotes('');
        setNextContactDate('');
        setNextActionInput('');
        setIsLogContactOpen(false);
      }
    } catch (err) {
      console.error('Falha ao registrar contato:', err);
    } finally {
      setIsSavingInteraction(false);
    }
  };

  const handleTriggerAnalysis = async () => {
    setIsAnalyzing(true);
    try {
      const res = await apiFetch(`/api/v1/places/${place.id}/analyze-website`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.data) {
          const updatedPlace: PlaceRecord = {
            ...place,
            web_intelligence_status: json.data.status,
            web_intelligence_score: json.data.scores?.overall_score,
            web_intelligence: json.data,
          };
          onPlaceUpdated?.(updatedPlace);
          if (opportunity) {
            setOpportunity({
              ...opportunity,
              web_intelligence: json.data,
              score: json.data.scores?.overall_score,
              qualification_tier: json.data.scores?.qualification_tier,
            });
          }
        }
      }
    } catch (err) {
      console.error('Falha ao analisar inteligência:', err);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const score = intel?.scores?.overall_score ?? place.web_intelligence_score;
  const qualificationTier = intel?.scores?.qualification_tier;
  const recommendedSolution =
    intel?.commercial_analysis?.recommended_solution ||
    intel?.commercial_analysis?.recommended_limber_solution ||
    'Presença Digital & Google Meu Negócio';
  const fitPoints =
    intel?.commercial_analysis?.fit_points ||
    intel?.commercial_analysis?.limber_fit_points ||
    [];

  const tabs: Array<{ id: LeadSheetTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: string }> = [
    { id: 'resumo', label: 'Resumo', icon: Sparkles },
    { id: 'oportunidades', label: 'Oportunidades IA', icon: TrendingUp },
    { id: 'digital', label: 'Presença Digital', icon: Globe },
    { id: 'empresa', label: 'Empresa', icon: Building2 },
    {
      id: 'avaliacoes',
      label: 'Avaliações',
      icon: Star,
      badge: parsedReviews.length > 0 ? String(parsedReviews.length) : place.review_count || undefined,
    },
    {
      id: 'fotos',
      label: 'Fotos & Mídia',
      icon: ImageIcon,
      badge: allPhotos.length > 0 ? String(allPhotos.length) : undefined,
    },
    {
      id: 'pipeline',
      label: 'Pipeline',
      icon: Briefcase,
      badge: opportunity?.contact_history?.length ? String(opportunity.contact_history.length) : undefined,
    },
    { id: 'brutos', label: 'Dados Brutos', icon: Code, badge: String(allFieldEntries.length) },
  ];

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-5 lg:p-6 overflow-y-auto"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-title"
        className="relative my-auto max-h-[92vh] w-full max-w-6xl xl:max-w-7xl flex flex-col rounded-2xl bg-[#080d1a] border border-slate-700/80 shadow-2xl text-slate-100 overflow-hidden"
      >
        {/* ================= 1. CABEÇALHO COMPACTO ================= */}
        <div className="border-b border-slate-800 bg-[#0a1122] px-6 py-4 shrink-0">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-blue-500/10 border border-blue-500/30 text-blue-300">
                  {place.category || 'Empresa'}
                </span>

                {(place.neighborhood || place.city) && (
                  <span className="text-xs text-slate-400 flex items-center gap-1 font-medium">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>
                      {place.neighborhood ? `${place.neighborhood}, ` : ''}
                      {place.city || ''}
                      {place.state ? ` - ${place.state}` : ''}
                    </span>
                  </span>
                )}

                {place.rating && (
                  <span className="text-xs text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    <span>{place.rating}</span>
                    {place.review_count && (
                      <span className="text-slate-400 font-normal">({place.review_count})</span>
                    )}
                  </span>
                )}

                {score !== undefined && (
                  <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-emerald-400" />
                    <span>
                      Score {score}/100{qualificationTier ? ` · Tier ${qualificationTier}` : ''}
                    </span>
                  </span>
                )}
              </div>

              <h2 id="lead-title" className="text-xl sm:text-2xl font-extrabold text-white tracking-tight truncate">
                {place.name}
              </h2>

              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                {place.phone ? (
                  <span className="flex items-center gap-1 font-mono text-slate-300">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    {place.phone}
                  </span>
                ) : (
                  <span className="text-slate-500 italic">Sem telefone</span>
                )}

                {place.website ? (
                  <a
                    href={place.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-blue-400 hover:underline truncate max-w-xs"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>{place.website.replace(/^https?:\/\/(www\.)?/, '')}</span>
                  </a>
                ) : (
                  <span className="text-amber-300/90 font-medium">Sem site próprio</span>
                )}

                {place.maps_url && (
                  <a
                    href={place.maps_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-slate-400 hover:text-slate-200"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Google Maps</span>
                  </a>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="flex flex-col items-start lg:items-end">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                  Etapa no Pipeline
                </span>
                <select
                  value={opportunity?.stage || ''}
                  onChange={(e) => handleStageChange(e.target.value as OpportunityStage)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors outline-none cursor-pointer ${
                    opportunity
                      ? STAGE_CONFIG[opportunity.stage]?.badgeClass || 'bg-slate-900 text-slate-200 border-slate-700'
                      : 'bg-slate-900/80 text-slate-400 border-slate-700 hover:border-slate-600'
                  }`}
                >
                  <option value="" disabled>
                    + Adicionar ao Pipeline...
                  </option>
                  {Object.entries(STAGE_CONFIG).map(([stg, cfg]) => (
                    <option key={stg} value={stg} className="bg-slate-900 text-slate-200">
                      {cfg.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar ficha do lead"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Ações Principais */}
          <div className="mt-3 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {hasValidPhone ? (
                <a
                  href={`tel:${cleanPhoneDigits}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Ligar</span>
                </a>
              ) : null}

              {whatsappUrl ? (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm transition-all"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setActiveTab('pipeline');
                  setIsLogContactOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-bold border border-slate-700 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Registrar Contato</span>
              </button>

              <button
                type="button"
                onClick={handleTriggerAnalysis}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-950/60 hover:bg-blue-900/60 text-blue-200 text-xs font-semibold border border-blue-500/40 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Sparkles className={`w-3.5 h-3.5 text-blue-400 ${isAnalyzing ? 'animate-spin' : ''}`} />
                <span>{isAnalyzing ? 'Analisando com IA...' : intel ? 'Atualizar Análise IA' : 'Gerar Análise IA'}</span>
              </button>
            </div>

            {onGoToKanban && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToKanban();
                }}
                className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline font-semibold cursor-pointer"
              >
                <span>Abrir no Kanban</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* ================= 2. BARRA DE 8 ABAS LEVES E FOCADAS ================= */}
        <div className="border-b border-slate-800 bg-[#060a16] px-4 sm:px-6 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ================= 3. CONTEÚDO DA ABA SELECIONADA ================= */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* ABA 1: RESUMO */}
          {activeTab === 'resumo' && (
            <div className="space-y-5">
              {/* Banner da Solução Recomendada */}
              <div className="rounded-2xl border border-blue-500/30 bg-blue-950/20 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-blue-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    Oferta Digital Recomendada
                  </span>
                  <h3 className="text-lg font-extrabold text-white">{recommendedSolution}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                    {intel?.commercial_analysis?.executive_summary ||
                      'Estabelecimento coletado no Google Maps. Clique em "Gerar Análise IA" para diagnosticar oportunidades de site próprio, Google Meu Negócio e marketing digital.'}
                  </p>
                </div>
                {score !== undefined && (
                  <div className="shrink-0 text-center px-5 py-3 rounded-xl bg-slate-900/90 border border-emerald-500/30">
                    <div className="text-3xl font-extrabold font-mono text-emerald-400">{score}</div>
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
                      Score {qualificationTier ? `· Tier ${qualificationTier}` : '/ 100'}
                    </div>
                  </div>
                )}
              </div>

              {/* Métricas de Score + Identidade */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 pb-2 border-b border-slate-800">
                    Perfil do Estabelecimento
                  </h4>
                  <div className="space-y-2 text-xs text-slate-300">
                    <p>
                      <strong className="text-slate-100">Atividade: </strong>
                      {intel?.business_identity?.primary_activity || place.category || '—'}
                    </p>
                    {intel?.business_identity?.target_audience && (
                      <p>
                        <strong className="text-slate-100">Público-alvo: </strong>
                        {intel.business_identity.target_audience}
                      </p>
                    )}
                    <p>
                      <strong className="text-slate-100">Endereço: </strong>
                      {place.address || '—'}
                    </p>
                    <p>
                      <strong className="text-slate-100">Status / Faixa de preço: </strong>
                      {place.business_status || 'Ativo'} {place.price_range ? `· ${place.price_range}` : ''}
                    </p>
                    {place.description && (
                      <p className="pt-1 text-slate-400 leading-relaxed">{place.description}</p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 pb-2 border-b border-slate-800">
                    Indicadores de Qualificação
                  </h4>
                  {intel?.scores ? (
                    <div className="space-y-3">
                      {[
                        { label: 'Aderência de Mercado', value: intel.scores.adherence_segment, color: 'bg-blue-500' },
                        { label: 'Maturidade Digital', value: intel.scores.digital_maturity, color: 'bg-cyan-500' },
                        { label: 'Potencial Comercial', value: intel.scores.commercial_potential, color: 'bg-emerald-500' },
                        { label: 'Confiabilidade das Evidências', value: intel.scores.evidence_reliability, color: 'bg-amber-500' },
                      ].map((metric) => (
                        <div key={metric.label} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-slate-300">{metric.label}</span>
                            <span className="font-mono font-bold text-slate-100">{metric.value}/100</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${metric.color}`}
                              style={{ width: `${Math.min(100, Math.max(0, metric.value))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-6 text-center space-y-3">
                      <p className="text-xs text-slate-400">
                        Nenhuma análise IA executada ainda para este estabelecimento.
                      </p>
                      <button
                        type="button"
                        onClick={handleTriggerAnalysis}
                        disabled={isAnalyzing}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{isAnalyzing ? 'Analisando...' : 'Executar Diagnóstico com IA'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ABA 2: OPORTUNIDADES IA */}
          {activeTab === 'oportunidades' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Diagnóstico e Produtos Digitais */}
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <TrendingUp className="w-4 h-4 text-amber-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Diagnóstico & Serviços Digitais para Ofertar
                    </h3>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {intel?.opportunity_signals?.observations ||
                      'Gere a análise com IA para mapear oportunidades de site próprio, otimização do Google Meu Negócio, SEO local, tráfego pago e redes sociais.'}
                  </p>

                  {intel?.opportunity_signals?.opportunity_areas &&
                    intel.opportunity_signals.opportunity_areas.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {intel.opportunity_signals.opportunity_areas.map((area, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold text-xs"
                          >
                            {area}
                          </span>
                        ))}
                      </div>
                    )}

                  {intel?.commercial_analysis?.solution_justification && (
                    <div className="p-3.5 rounded-xl bg-blue-950/30 border border-blue-500/25 text-xs text-slate-200 leading-relaxed">
                      <strong className="text-blue-300 block mb-1">Por que ofertar ({recommendedSolution}):</strong>
                      {intel.commercial_analysis.solution_justification}
                    </div>
                  )}
                </div>

                {/* Pontos de Aderência + Lacunas */}
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Argumentos de Venda & Lacunas
                    </h3>
                  </div>

                  {fitPoints.length > 0 ? (
                    <div className="space-y-2">
                      {fitPoints.map((fit, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 text-xs text-slate-200"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{fit}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Sem pontos de aderência mapeados ainda.</p>
                  )}

                  {intel?.commercial_analysis?.information_gaps &&
                    intel.commercial_analysis.information_gaps.length > 0 && (
                      <div className="pt-2 border-t border-slate-800">
                        <strong className="text-xs text-slate-300 block mb-1.5">Lacunas a Investigar:</strong>
                        <ul className="list-disc list-inside space-y-1 text-xs text-slate-400">
                          {intel.commercial_analysis.information_gaps.map((gap, idx) => (
                            <li key={idx}>{gap}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              </div>

              {/* Perguntas de Sondagem */}
              <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <HelpCircle className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Roteiro de Perguntas para Abordagem (Discovery)
                    </h3>
                  </div>
                  <span className="text-[11px] text-slate-400">Clique para copiar</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {(intel?.commercial_analysis?.seller_discovery_questions?.length
                    ? intel.commercial_analysis.seller_discovery_questions
                    : [
                        'Hoje os clientes encontram vocês pelo Google Maps ou já possuem site próprio para captar contatos?',
                        'Vocês investem em Google Ads, Instagram ou SEO local para atrair clientes da região?',
                        'Como estão gerenciando as fotos, avaliações e respostas no Google Meu Negócio?',
                      ]
                  ).map((question, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-900/90 border border-slate-800"
                    >
                      <span className="h-5 w-5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <p className="text-xs text-slate-200 leading-snug flex-1">"{question}"</p>
                      <button
                        type="button"
                        onClick={() => handleCopy(question, `q_${idx}`)}
                        className="text-slate-500 hover:text-slate-200 p-1 cursor-pointer shrink-0"
                        title="Copiar pergunta"
                      >
                        {copiedKey === `q_${idx}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ABA 3: PRESENÇA DIGITAL */}
          {activeTab === 'digital' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-slate-800 bg-[#091124]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Site Próprio
                  </span>
                  {place.website ? (
                    <a
                      href={place.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-bold text-blue-400 hover:underline flex items-center gap-1.5 truncate"
                    >
                      <Globe className="w-4 h-4 shrink-0" />
                      <span className="truncate">{place.website.replace(/^https?:\/\//, '')}</span>
                    </a>
                  ) : (
                    <span className="text-xs text-amber-300 font-semibold">Não possui site (Alta oportunidade)</span>
                  )}
                </div>

                <div className="p-4 rounded-xl border border-slate-800 bg-[#091124]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Maturidade Digital
                  </span>
                  <span className="text-sm font-bold text-emerald-300">
                    {intel?.digital_maturity?.level || (place.website ? 'Intermediária' : 'Inicial / Local')}
                    {intel?.scores?.digital_maturity !== undefined ? ` (${intel.scores.digital_maturity}%)` : ''}
                  </span>
                </div>

                <div className="p-4 rounded-xl border border-slate-800 bg-[#091124]">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                    Link de Agendamento
                  </span>
                  {place.booking_url ? (
                    <a
                      href={place.booking_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-blue-400 hover:underline flex items-center gap-1 truncate"
                    >
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{place.booking_url}</span>
                    </a>
                  ) : (
                    <span className="text-xs text-slate-500 italic">Não configurado</span>
                  )}
                </div>
              </div>

              {/* Redes Sociais & Tecnologias */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <Share2 className="w-4 h-4 text-blue-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Redes Sociais Encontradas ({socialLinks.length})
                    </h3>
                  </div>
                  {socialLinks.length > 0 ? (
                    <div className="space-y-2">
                      {socialLinks.map((link, idx) => (
                        <a
                          key={idx}
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between p-2.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-blue-500/40 text-xs text-blue-300"
                        >
                          <span className="truncate">{link}</span>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 ml-2" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Nenhuma rede social vinculada na ficha do Google Maps.</p>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <Tag className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Tecnologias Detectadas ({intel?.digital_maturity?.detected_technologies?.length || 0})
                    </h3>
                  </div>
                  {intel?.digital_maturity?.detected_technologies?.length ? (
                    <div className="flex flex-wrap gap-2">
                      {intel.digital_maturity.detected_technologies.map((tech, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/25 text-indigo-300 font-mono text-xs font-semibold"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      {intel?.digital_maturity?.digital_processes_summary ||
                        'Nenhuma tecnologia web detectada até o momento.'}
                    </p>
                  )}
                </div>
              </div>

              {/* Evidências */}
              <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Evidências e Fontes ({intel?.evidences?.length || 0})
                  </h3>
                </div>
                {intel?.evidences?.length ? (
                  <div className="space-y-2">
                    {intel.evidences.map((ev, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-slate-200 block">{ev.info}</span>
                          <span className="text-slate-500 text-[11px]">{ev.evidence_type}</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/10 text-blue-300 border border-blue-500/30">
                            {ev.confidence}
                          </span>
                          {ev.url && (
                            <a
                              href={ev.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-400 hover:underline flex items-center gap-1"
                            >
                              <span>Abrir</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Execute a Análise IA para rastrear evidências do site e da ficha.</p>
                )}
              </div>
            </div>
          )}

          {/* ABA 4: EMPRESA (TODOS OS DADOS CADASTRAIS, HORÁRIOS, ATRIBUTOS, ACESSIBILIDADE, MOVIMENTO) */}
          {activeTab === 'empresa' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 pb-2 border-b border-slate-800 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-blue-400" /> Dados Cadastrais & Localização
                  </h3>
                  <div className="space-y-2 text-xs">
                    {[
                      ['Nome', place.name],
                      ['Categoria', place.category],
                      ['Endereço', place.address],
                      ['Bairro', place.neighborhood],
                      ['Cidade / UF', [place.city, place.state].filter(Boolean).join(' / ')],
                      ['CEP', place.postal_code],
                      ['País', place.country],
                      ['Plus Code', place.plus_code],
                      ['Coordenadas', place.latitude && place.longitude ? `${place.latitude}, ${place.longitude}` : ''],
                      ['ID da Ficha', place.source_place_id],
                    ].map(([label, val]) => (
                      <div key={label} className="flex justify-between gap-4 py-1 border-b border-slate-800/60 last:border-0">
                        <span className="text-slate-400 shrink-0">{label}</span>
                        <span className="font-medium text-slate-100 text-right break-all">{val || '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 pb-2 border-b border-slate-800 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-emerald-400" /> Operação & Funcionamento
                  </h3>
                  <div className="space-y-2 text-xs">
                    {[
                      ['Status', place.business_status || 'Ativo'],
                      ['Faixa de Preço', place.price_range],
                      ['Próxima Abertura', place.next_opening_text || [place.next_open_day, place.next_open_time].filter(Boolean).join(' ')],
                      ['Canais', intel?.operational_structure?.support_channels?.join(', ')],
                      ['Unidades', intel?.operational_structure?.unit_count_estimate],
                      ['Coletado em', place.collected_at ? new Date(place.collected_at).toLocaleString('pt-BR') : ''],
                    ].map(([label, val]) => (
                      <div key={label} className="flex justify-between gap-4 py-1 border-b border-slate-800/60 last:border-0">
                        <span className="text-slate-400 shrink-0">{label}</span>
                        <span className="font-medium text-slate-100 text-right">{val || '—'}</span>
                      </div>
                    ))}
                  </div>

                  {place.description && (
                    <div className="pt-2 border-t border-slate-800">
                      <span className="text-[11px] font-bold uppercase text-slate-400 block mb-1">Descrição Pública</span>
                      <p className="text-xs text-slate-300 leading-relaxed">{place.description}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Horários */}
              {place.opening_hours && (
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 pb-2 border-b border-slate-800 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-blue-400" /> Horários de Funcionamento
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {place.opening_hours.split('\n').filter(Boolean).map((line, idx) => (
                      <div key={idx} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-200">
                        {line}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Atributos, Serviços, Acessibilidade e Horários de Pico */}
              {(parsedAttributes.length > 0 ||
                Object.keys(additionalAttributes).length > 0 ||
                accessibilityAttributes.length > 0 ||
                popularTimes) && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {(parsedAttributes.length > 0 || Object.keys(additionalAttributes).length > 0) && (
                    <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 pb-2 border-b border-slate-800">
                        Serviços & Atributos da Ficha
                      </h3>
                      {parsedAttributes.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {parsedAttributes.map((attr, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-md bg-slate-900 border border-slate-700 text-slate-200 text-xs"
                            >
                              {attr}
                            </span>
                          ))}
                        </div>
                      )}
                      {Object.entries(additionalAttributes).map(([section, items]) => (
                        <div key={section} className="pt-2">
                          <span className="text-[11px] font-bold text-blue-300 block mb-1">{section}</span>
                          <div className="flex flex-wrap gap-1.5">
                            {(Array.isArray(items) ? items : [String(items)]).map((item, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300 text-[11px]"
                              >
                                {String(item)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {(accessibilityAttributes.length > 0 || popularTimes) && (
                    <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-4">
                      {accessibilityAttributes.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                            <Accessibility className="w-4 h-4 text-cyan-400" /> Acessibilidade
                          </h3>
                          <div className="flex flex-wrap gap-1.5">
                            {accessibilityAttributes.map((item, idx) => (
                              <span
                                key={idx}
                                className="px-2.5 py-1 rounded-md bg-cyan-950/40 border border-cyan-500/30 text-cyan-200 text-xs"
                              >
                                {item}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {popularTimes && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                            <BarChart3 className="w-4 h-4 text-amber-400" /> Horários de Movimento
                          </h3>
                          <pre className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-300 overflow-x-auto max-h-48">
                            {JSON.stringify(popularTimes, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ABA 5: AVALIAÇÕES */}
          {activeTab === 'avaliacoes' && (
            <div className="space-y-5">
              {/* Resumo + Distribuição */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Nota no Google Maps</h3>
                    <p className="text-xs text-slate-400 mt-1">
                      {place.review_count ? `${place.review_count} avaliações públicas` : 'Sem avaliações registradas'}
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-4xl font-extrabold text-amber-300 font-mono">
                      {place.rating && !Number.isNaN(parseFloat(place.rating))
                        ? parseFloat(place.rating).toFixed(1)
                        : '—'}
                    </div>
                    <div className="flex items-center justify-end gap-0.5 mt-1">
                      {Array.from({ length: 5 }).map((_, i) => {
                        const parsedRating = place.rating ? parseFloat(place.rating) : 0;
                        return (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              !Number.isNaN(parsedRating) && i < Math.floor(parsedRating)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-700'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Distribuição por estrelas */}
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                    Distribuição por Estrelas
                  </h3>
                  {Object.keys(ratingDistribution).length > 0 ? (
                    (() => {
                      const total = Object.values(ratingDistribution).reduce((acc, v) => acc + v, 0) || 1;
                      return ['5', '4', '3', '2', '1'].map((starKey) => {
                        const count = ratingDistribution[starKey] || 0;
                        const pct = Math.round((count / total) * 100);
                        return (
                          <div key={starKey} className="flex items-center gap-2 text-xs">
                            <span className="w-8 font-mono text-amber-300">{starKey}★</span>
                            <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                              <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="w-12 text-right font-mono text-slate-400">{count}</span>
                          </div>
                        );
                      });
                    })()
                  ) : (
                    <p className="text-xs text-slate-500">Distribuição detalhada não disponível nesta ficha.</p>
                  )}
                </div>
              </div>

              {/* Tópicos e Destaques */}
              {(reviewTopics.length > 0 || reviewHighlights.length > 0) && (
                <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                  {reviewTopics.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                        Tópicos Mais Citados
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {reviewTopics.map((topic, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200"
                          >
                            {topic.label}
                            {topic.count !== undefined ? ` (${topic.count})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {reviewHighlights.length > 0 && (
                    <div className="pt-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
                        Destaques das Avaliações
                      </h4>
                      <div className="space-y-1.5">
                        {reviewHighlights.map((hl, idx) => (
                          <p key={idx} className="text-xs text-slate-300 italic">
                            "{hl}"
                          </p>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Lista Completa de Comentários */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-blue-400" />
                  Comentários Coletados ({parsedReviews.length})
                </h3>
                {parsedReviews.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {parsedReviews.map((rev, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl bg-[#091124] border border-slate-800 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-100">
                            {rev.author || rev.author_name || `Avaliador #${idx + 1}`}
                          </span>
                          <div className="flex items-center gap-2">
                            {(rev.rating || rev.stars) && (
                              <span className="text-amber-300 font-mono font-bold">
                                ★ {rev.rating || rev.stars}
                              </span>
                            )}
                            {(rev.date || rev.relative_date || rev.published_at) && (
                              <span className="text-slate-500">
                                {rev.date || rev.relative_date || rev.published_at}
                              </span>
                            )}
                          </div>
                        </div>
                        {(rev.text || rev.comment) && (
                          <p className="text-xs text-slate-300 leading-relaxed">{rev.text || rev.comment}</p>
                        )}
                        {(rev.owner_response || rev.response) && (
                          <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] text-slate-400">
                            <strong className="text-blue-300">Resposta do proprietário: </strong>
                            {rev.owner_response || rev.response}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 rounded-xl border border-slate-800 bg-[#091124]">
                    Nenhum comentário individual foi extraído para este estabelecimento.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ABA 6: FOTOS & MÍDIA (TODAS AS IMAGENS COM LIGHTBOX + VÍDEOS) */}
          {activeTab === 'fotos' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Galeria Completa de Fotos ({allPhotos.length})
                  </h3>
                  <p className="text-xs text-slate-400">
                    Clique em qualquer imagem para ampliar em tela cheia.
                    {place.visible_photos_count ? ` Total exibido no Google Maps: ${place.visible_photos_count}.` : ''}
                  </p>
                </div>
              </div>

              {allPhotos.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                  {allPhotos.map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="group relative aspect-square rounded-xl overflow-hidden bg-slate-900 border border-slate-800 hover:border-blue-500/60 block shadow-md cursor-pointer"
                    >
                      <img
                        src={url}
                        alt={`${place.name} - Foto ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                      />
                      <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                        <ZoomIn className="w-5 h-5" />
                      </div>
                      <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-mono text-slate-200">
                        #{idx + 1}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-10 text-center text-xs text-slate-500 rounded-xl border border-slate-800 bg-[#091124]">
                  Nenhuma foto foi capturada nesta coleta.
                </div>
              )}

              {allVideos.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                    <VideoIcon className="w-4 h-4 text-indigo-400" /> Vídeos ({allVideos.length})
                  </h3>
                  <div className="space-y-2">
                    {allVideos.map((vid, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-slate-300 truncate">{vid}</span>
                        {vid.startsWith('http') && (
                          <a
                            href={vid}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-400 hover:underline flex items-center gap-1 shrink-0"
                          >
                            <span>Abrir vídeo</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ABA 7: PIPELINE & CONTATOS */}
          {activeTab === 'pipeline' && (
            <div className="space-y-5">
              {/* Dados Comerciais da Oportunidade */}
              <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-6 flex-wrap">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                      Valor Estimado
                    </span>
                    {isEditingDeal ? (
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-xs text-slate-400">R$</span>
                        <input
                          type="number"
                          placeholder="0,00"
                          value={dealValueInput}
                          onChange={(e) => setDealValueInput(e.target.value)}
                          className="w-28 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-emerald-300 font-mono font-bold"
                        />
                      </div>
                    ) : (
                      <span className="text-lg font-bold font-mono text-emerald-400">
                        {opportunity?.deal_value && opportunity.deal_value > 0
                          ? `R$ ${opportunity.deal_value.toLocaleString('pt-BR')}`
                          : 'Não orçado'}
                      </span>
                    )}
                  </div>

                  <div className="border-l border-slate-800 pl-5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                      Decisor / Contato
                    </span>
                    {isEditingDeal ? (
                      <input
                        type="text"
                        placeholder="Nome do decisor"
                        value={contactNameInput}
                        onChange={(e) => setContactNameInput(e.target.value)}
                        className="mt-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-slate-200"
                      />
                    ) : (
                      <span className="text-sm font-semibold text-slate-200">
                        {opportunity?.contact_name || 'A identificar'}
                      </span>
                    )}
                  </div>

                  <div className="border-l border-slate-800 pl-5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                      Responsável
                    </span>
                    {isEditingDeal ? (
                      <input
                        type="text"
                        placeholder="Vendedor"
                        value={assignedToInput}
                        onChange={(e) => setAssignedToInput(e.target.value)}
                        className="mt-1 px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-slate-200"
                      />
                    ) : (
                      <span className="text-sm font-semibold text-slate-200">
                        {opportunity?.assigned_to || 'Não atribuído'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isEditingDeal ? (
                    <>
                      <button
                        type="button"
                        onClick={handleSaveDealDetails}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Salvar
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingDeal(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsEditingDeal(true)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer"
                    >
                      Editar Oportunidade
                    </button>
                  )}
                </div>
              </div>

              {/* Formulário de Novo Contato */}
              {isLogContactOpen && (
                <form
                  onSubmit={handleLogInteraction}
                  className="p-5 rounded-2xl bg-slate-900/90 border border-blue-500/30 space-y-3"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                      Registrar Novo Contato
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsLogContactOpen(false)}
                      className="text-slate-400 hover:text-slate-200 text-xs cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={contactType}
                      onChange={(e) => setContactType(e.target.value as ContactInteractionType)}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500"
                    >
                      <option value="ligacao">Ligação Telefônica</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="reuniao">Reunião / Visita</option>
                      <option value="email">E-mail</option>
                      <option value="outro">Outro</option>
                    </select>

                    <select
                      value={contactOutcome}
                      onChange={(e) => setContactOutcome(e.target.value as ContactInteractionOutcome)}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500"
                    >
                      <option value="sucesso">Falou com decisor</option>
                      <option value="sem_resposta">Sem resposta</option>
                      <option value="reagendado">Reagendado</option>
                      <option value="recusado">Sem interesse</option>
                    </select>

                    <input
                      type="date"
                      value={nextContactDate}
                      onChange={(e) => setNextContactDate(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500"
                    />
                  </div>

                  <textarea
                    rows={2}
                    value={contactNotes}
                    onChange={(e) => setContactNotes(e.target.value)}
                    placeholder="Resumo da conversa e próximos passos..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500 resize-none"
                    required
                  />

                  <div className="flex items-center justify-between gap-3">
                    <input
                      type="text"
                      placeholder="Próxima ação..."
                      value={nextActionInput}
                      onChange={(e) => setNextActionInput(e.target.value)}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      disabled={isSavingInteraction || !contactNotes.trim()}
                      className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingInteraction ? 'Salvando...' : 'Salvar Contato'}
                    </button>
                  </div>
                </form>
              )}

              {/* Histórico */}
              <div className="rounded-2xl border border-slate-800 bg-[#091124] p-5 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    Histórico de Interações ({opportunity?.contact_history?.length || 0})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setIsLogContactOpen(true)}
                    className="text-xs text-blue-400 hover:underline font-semibold cursor-pointer"
                  >
                    + Novo Contato
                  </button>
                </div>

                {opportunity?.contact_history?.length ? (
                  <div className="space-y-2.5">
                    {opportunity.contact_history.map((interaction, idx) => (
                      <div key={interaction.id || idx} className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-200 uppercase">
                            {interaction.type} ·{' '}
                            <span className="text-slate-500 font-normal">
                              {new Date(interaction.created_at).toLocaleString('pt-BR')}
                            </span>
                          </span>
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700">
                            {interaction.outcome}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{interaction.notes}</p>
                        {interaction.next_contact_at && (
                          <div className="text-[11px] text-amber-300 flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            <span>Retorno: {new Date(interaction.next_contact_at).toLocaleDateString('pt-BR')}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="py-6 text-center text-xs text-slate-500">
                    Nenhum contato registrado ainda.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* ABA 8: DADOS BRUTOS (TODOS OS CAMPOS RASPADOS + JSON) */}
          {activeTab === 'brutos' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="text"
                    value={technicalSearch}
                    onChange={(e) => setTechnicalSearch(e.target.value)}
                    placeholder="Filtrar todos os campos raspados..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-200 outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleCopy(JSON.stringify(place, null, 2), 'raw_json')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer"
                >
                  {copiedKey === 'raw_json' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>JSON Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar JSON Completo</span>
                    </>
                  )}
                </button>
              </div>

              <div className="rounded-xl border border-slate-800 overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-slate-400 font-mono text-[11px] uppercase border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 w-52">Campo</th>
                      <th className="py-2.5 px-3">Valor Raspado</th>
                      <th className="py-2.5 px-3 w-16 text-right">Copiar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {filteredFields.map(([k, v]) => {
                      const strVal =
                        v !== null && v !== undefined && v !== ''
                          ? typeof v === 'object'
                            ? JSON.stringify(v)
                            : String(v)
                          : '';
                      return (
                        <tr key={k} className="hover:bg-slate-900/50">
                          <td className="py-2 px-3 font-semibold text-slate-300 align-top">{k}</td>
                          <td className="py-2 px-3 text-slate-400 break-all max-w-xl">
                            {strVal ? (strVal.length > 360 ? `${strVal.slice(0, 360)}...` : strVal) : '—'}
                          </td>
                          <td className="py-2 px-3 text-right align-top">
                            {strVal && (
                              <button
                                type="button"
                                onClick={() => handleCopy(strVal, `field_${k}`)}
                                className="text-slate-500 hover:text-slate-200 p-1 cursor-pointer"
                                title="Copiar valor completo"
                              >
                                {copiedKey === `field_${k}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Lightbox para ampliação de imagens */}
      {lightboxIndex !== null && allPhotos[lightboxIndex] && (
        <div
          className="fixed inset-0 z-[10000] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            className="absolute top-4 right-4 p-2.5 rounded-xl bg-slate-900/90 text-white hover:bg-slate-800 cursor-pointer"
            aria-label="Fechar imagem"
          >
            <X className="w-5 h-5" />
          </button>

          {allPhotos.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex - 1 + allPhotos.length) % allPhotos.length);
                }}
                className="absolute left-4 p-3 rounded-full bg-slate-900/90 text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Foto anterior"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((lightboxIndex + 1) % allPhotos.length);
                }}
                className="absolute right-4 p-3 rounded-full bg-slate-900/90 text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Próxima foto"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div className="max-w-5xl max-h-[88vh] flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img
              src={allPhotos[lightboxIndex]}
              alt={`${place.name} - Foto ${lightboxIndex + 1}`}
              referrerPolicy="no-referrer"
              className="max-h-[80vh] max-w-full object-contain rounded-xl shadow-2xl"
            />
            <div className="flex items-center gap-4 text-xs text-slate-300">
              <span className="font-mono">
                Foto {lightboxIndex + 1} de {allPhotos.length}
              </span>
              <a
                href={allPhotos[lightboxIndex]}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 hover:underline flex items-center gap-1"
              >
                <span>Abrir original</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
