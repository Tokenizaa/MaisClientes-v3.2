import React, { useState, useEffect, useCallback } from 'react';
import {
  Download,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  Puzzle,
  ClipboardList,
  RefreshCw,
  Eye,
  EyeOff,
  FolderOpen,
  Settings2,
  ShieldCheck,
  Terminal,
  ExternalLink,
} from 'lucide-react';
import { ScrapeJob } from '../shared/types';
import { apiFetch, getAuthToken } from '../utils/api';

export interface ExtensionScrapeProps {
  onGoToResults?: () => void;
}

export const ExtensionScrapeScreen: React.FC<ExtensionScrapeProps> = ({
  onGoToResults,
}) => {
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [extensionJobs, setExtensionJobs] = useState<ScrapeJob[]>([]);
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);

  const platformUrl = window.location.origin;
  const authToken = getAuthToken() || '';
  const maskedToken = authToken
    ? authToken.length > 14
      ? `${authToken.slice(0, 8)}••••••••••••${authToken.slice(-6)}`
      : '••••••••••••'
    : '';

  const copyText = async (value: string, fieldKey: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(fieldKey);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const loadExtensionJobs = useCallback(async () => {
    setIsLoadingJobs(true);
    try {
      const res = await apiFetch('/api/v1/jobs', { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      const allJobs: ScrapeJob[] = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
      const filtered = allJobs
        .filter((j) => j.source === 'browser_extension')
        .slice(0, 6);
      setExtensionJobs(filtered);
    } catch {
      // Ignore transient errors
    } finally {
      setIsLoadingJobs(false);
    }
  }, []);

  useEffect(() => {
    void loadExtensionJobs();
    const interval = setInterval(() => { void loadExtensionJobs(); }, 5000);
    return () => clearInterval(interval);
  }, [loadExtensionJobs]);

  const handleDownloadExtension = async () => {
    setIsDownloading(true);
    setDownloadError('');
    try {
      const res = await apiFetch('/api/v1/extension/download', { cache: 'no-store' });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Falha ao baixar pacote (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mapscrape-extension.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setDownloadError(err instanceof Error ? err.message : 'Erro ao baixar a extensão.');
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-4 space-y-6">
      {/* Header + Download Card */}
      <div className="bg-[#0b1429] border border-[#17274f] rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-semibold uppercase tracking-wider">
              <Puzzle className="w-3.5 h-3.5 text-blue-400" />
              <span>Instalação Direta · Modo Desenvolvedor</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Extensão do Navegador
            </h1>
            <p className="text-slate-300 text-sm max-w-2xl leading-relaxed">
              Coleta estabelecimentos diretamente do Google Maps usando o seu próprio Chrome, Edge ou Brave — sem precisar da Chrome Web Store e sem consumir slots de Browserless.
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadExtension}
            disabled={isDownloading}
            className="shrink-0 inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm rounded-xl shadow-lg shadow-blue-950/50 transition-colors cursor-pointer"
          >
            {isDownloading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{isDownloading ? 'Gerando pacote...' : 'Baixar Extensão (.zip)'}</span>
          </button>
        </div>

        {downloadError && (
          <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{downloadError}</span>
          </div>
        )}

        {/* Step-by-step Developer Mode Installation Guide */}
        <div className="bg-[#070e20] border border-[#1d3162] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-blue-400" />
              Passo a passo para instalar como Desenvolvedor
            </h2>
            <button
              type="button"
              onClick={() => copyText('chrome://extensions', 'chrome_url')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b1429] hover:bg-[#122247] border border-[#1d3162] text-xs font-mono text-blue-300 transition-colors cursor-pointer"
            >
              {copiedField === 'chrome_url' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-300">Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar chrome://extensions</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="p-4 rounded-xl bg-[#0b1429]/80 border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                <span className="w-5 h-5 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-[11px]">1</span>
                <span>Baixe e descompacte o ZIP</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Clique em <strong>Baixar Extensão (.zip)</strong> acima e extraia a pasta <code className="text-blue-300">mapscrape-extension</code> para um local fixo no seu computador (não apague a pasta depois).
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0b1429]/80 border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                <span className="w-5 h-5 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-[11px]">2</span>
                <span>Abra a página de extensões</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Abra uma nova aba no navegador e cole <code className="text-blue-300">chrome://extensions</code> (no Edge use <code className="text-blue-300">edge://extensions</code>; no Brave <code className="text-blue-300">brave://extensions</code>).
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0b1429]/80 border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                <span className="w-5 h-5 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-[11px]">3</span>
                <span>Ative o Modo do Desenvolvedor</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                No canto superior direito da página de extensões, ative a chave <strong>Modo do desenvolvedor</strong> (<em>Developer mode</em>).
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0b1429]/80 border border-slate-800/80 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-bold text-blue-300">
                <span className="w-5 h-5 rounded-full bg-blue-600/30 border border-blue-500/40 flex items-center justify-center text-[11px]">4</span>
                <span>Carregue a pasta descompactada</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Clique em <strong>Carregar sem compactação</strong> (<em>Load unpacked</em>) e selecione a pasta <code className="text-blue-300">mapscrape-extension</code> que contém o <code className="text-blue-300">manifest.json</code>.
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-blue-950/30 border border-blue-500/20 text-xs text-blue-200 flex items-start gap-2.5">
            <FolderOpen className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
            <span>
              <strong>Dica:</strong> o pacote baixado já vem pré-configurado com a URL desta plataforma. Depois de carregar a extensão, fixe-a na barra do Chrome, abra o ícone <strong>MapScrape</strong> e cole o Token abaixo.
            </span>
          </div>
        </div>

        {/* Quick Connection Credentials */}
        <div className="bg-[#070e20] border border-[#1d3162] rounded-xl p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Dados de Conexão para colar na Extensão
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-400 uppercase">URL da Plataforma</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={platformUrl}
                  className="flex-1 rounded-lg border border-[#1d3162] bg-[#0b1429] px-3 py-2.5 text-xs font-mono text-slate-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyText(platformUrl, 'url')}
                  className="px-3 py-2.5 rounded-lg bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedField === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'url' ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-400 uppercase">Seu Token de Acesso</label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={showToken ? authToken : maskedToken}
                  placeholder="Faça login para gerar token"
                  className="flex-1 rounded-lg border border-[#1d3162] bg-[#0b1429] px-3 py-2.5 text-xs font-mono text-slate-200 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  className="p-2.5 rounded-lg bg-[#0b1429] hover:bg-[#122247] border border-[#1d3162] text-slate-300 cursor-pointer"
                  title={showToken ? 'Ocultar token' : 'Mostrar token'}
                >
                  {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  disabled={!authToken}
                  onClick={() => copyText(authToken, 'token')}
                  className="px-3 py-2.5 rounded-lg bg-blue-600/15 hover:bg-blue-600/25 disabled:opacity-40 border border-blue-500/30 text-blue-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedField === 'token' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'token' ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Monitor of Extension Jobs */}
      <div className="bg-[#0b1429] border border-[#17274f] rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              Coletas Recentes via Extensão
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { void loadExtensionJobs(); }}
              disabled={isLoadingJobs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#070e20] hover:bg-[#122247] border border-[#1d3162] text-xs font-medium text-slate-300 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingJobs ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            {onGoToResults && (
              <button
                type="button"
                onClick={onGoToResults}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Ver Base de Leads</span>
              </button>
            )}
          </div>
        </div>

        {extensionJobs.length === 0 ? (
          <div className="p-6 rounded-xl bg-[#070e20] border border-[#1d3162]/60 text-center text-xs text-slate-400">
            Nenhuma coleta iniciada pela extensão ainda. Instale o pacote acima, conecte seu token e inicie uma busca pelo popup da extensão.
          </div>
        ) : (
          <div className="space-y-2.5">
            {extensionJobs.map((job) => (
              <div
                key={job.id}
                className="p-4 rounded-xl bg-[#070e20] border border-[#1d3162] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-white truncate">
                      {job.segment} · {job.location}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${
                        job.status === 'completed'
                          ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                          : job.status === 'running'
                            ? 'bg-blue-950/60 border-blue-500/40 text-blue-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                      }`}
                    >
                      {job.status === 'completed' ? 'Concluída' : job.status === 'running' ? 'Em andamento' : job.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 truncate">{job.status_message || job.current_step}</p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <div className="text-sm font-mono font-bold text-blue-300">
                      {job.total_collected}/{job.limit_requested}
                    </div>
                    <div className="text-[10px] text-slate-500 uppercase">Salvos</div>
                  </div>
                  {onGoToResults && job.total_collected > 0 && (
                    <button
                      type="button"
                      onClick={onGoToResults}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/30 text-blue-300 text-xs font-semibold cursor-pointer"
                    >
                      <span>Abrir Leads</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
