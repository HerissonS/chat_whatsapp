import { ChevronLeft, ChevronRight, Download, Loader2, X } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface LightboxItem {
  src: string;
  title?: string;
  subtitle?: string;
  downloadHref?: string;
  /** Identificador estável (ex.: id da mensagem), usado para manter a imagem atual ao carregar mais. */
  key?: string | number;
}

export interface LightboxOptions {
  /**
   * Carrega imagens mais antigas (ex.: próxima página do histórico da conversa).
   * Devolve a lista completa atualizada e se ainda há mais para carregar.
   */
  loadOlder?: () => Promise<{ items: LightboxItem[]; more: boolean }>;
}

type Open = (item: LightboxItem | LightboxItem[], index?: number, opts?: LightboxOptions) => void;

const Ctx = createContext<{ open: Open } | null>(null);

interface State {
  items: LightboxItem[];
  index: number;
  loadOlder?: LightboxOptions['loadOlder'];
}

/**
 * Visualizador de imagem na própria página (fotos da conversa e fotos de perfil).
 * Com várias imagens, navega pelas setas da tela, pelas setas do teclado ou deslizando o dedo.
 * Fecha com o X, com Esc ou clicando fora da imagem.
 */
export function LightboxProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(false);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const touchX = useRef<number | null>(null);
  const close = useCallback(() => setState(null), []);

  const item = state ? state.items[state.index] : null;
  const total = state?.items.length ?? 0;
  const canPrev = !!state && (state.index > 0 || !!state.loadOlder);
  const canNext = !!state && state.index < total - 1;

  const prev = useCallback(async () => {
    if (!state || loading) return;
    if (state.index > 0) return setState({ ...state, index: state.index - 1 });
    if (!state.loadOlder) return;
    // Chegou na primeira imagem carregada: busca o histórico anterior e continua dela.
    setLoading(true);
    try {
      const current = state.items[state.index];
      const r = await state.loadOlder();
      const pos = r.items.findIndex((i) => i.key === current.key);
      setState((s) =>
        s && s.items[s.index]?.key === current.key
          ? { items: r.items, index: pos > 0 ? pos - 1 : Math.max(pos, 0), loadOlder: r.more ? s.loadOlder : undefined }
          : s,
      );
    } finally {
      setLoading(false);
    }
  }, [state, loading]);

  const next = useCallback(() => {
    if (state && state.index < state.items.length - 1) setState({ ...state, index: state.index + 1 });
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Impede que o Esc também feche a conversa aberta.
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void prev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [state, close, prev, next]);

  // Foco no botão de fechar ao abrir; devolve o foco ao fechar.
  const isOpen = !!state;
  useEffect(() => {
    if (!isOpen) return;
    lastFocus.current = document.activeElement as HTMLElement;
    closeBtn.current?.focus();
    return () => lastFocus.current?.focus?.();
  }, [isOpen]);

  // Pré-carrega as imagens vizinhas para a troca ser instantânea.
  useEffect(() => {
    if (!state) return;
    for (const i of [state.index - 1, state.index + 1]) {
      const it = state.items[i];
      if (it) new Image().src = it.src;
    }
  }, [state]);

  const open = useCallback<Open>((it, index = 0, opts) => {
    const items = Array.isArray(it) ? it : [it];
    if (!items.length) return;
    setState({ items, index: Math.min(Math.max(index, 0), items.length - 1), loadOlder: opts?.loadOlder });
  }, []);
  const value = useMemo(() => ({ open }), [open]);

  const navBtn = 'absolute top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white/90 hover:bg-black/70 hover:text-white disabled:opacity-0';

  return (
    <Ctx.Provider value={value}>
      {children}
      {state &&
        item &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={item.title ?? 'Imagem'}
            className="fixed inset-0 z-[70] flex flex-col bg-black/85"
            onMouseDown={(e) => e.target === e.currentTarget && close()}
          >
            <div className="flex items-center gap-3 px-4 py-3 text-white" onMouseDown={(e) => e.target === e.currentTarget && close()}>
              <div className="min-w-0 flex-1">
                {item.title && <div className="truncate text-sm font-medium">{item.title}</div>}
                {item.subtitle && <div className="truncate text-xs text-white/60">{item.subtitle}</div>}
              </div>
              {total > 1 && (
                <span className="shrink-0 text-sm text-white/70 tabular-nums" aria-live="polite">
                  {state.index + 1} de {total}
                  {state.loadOlder ? '+' : ''}
                </span>
              )}
              {item.downloadHref && (
                <a href={item.downloadHref} download className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white" aria-label="Baixar" title="Baixar">
                  <Download className="size-5" />
                </a>
              )}
              <button ref={closeBtn} type="button" onClick={close} className="rounded-full p-2 text-white/80 hover:bg-white/10 hover:text-white" aria-label="Fechar (Esc)" title="Fechar (Esc)">
                <X className="size-6" />
              </button>
            </div>
            <div
              className="relative flex min-h-0 flex-1 items-center justify-center p-4 sm:px-16"
              onMouseDown={(e) => e.target === e.currentTarget && close()}
              onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
              onTouchEnd={(e) => {
                if (touchX.current == null) return;
                const dx = e.changedTouches[0].clientX - touchX.current;
                touchX.current = null;
                if (dx > 50) void prev();
                else if (dx < -50) next();
              }}
            >
              {(canPrev || canNext) && (
                <button type="button" onClick={() => void prev()} disabled={!canPrev || loading} className={`${navBtn} left-2 sm:left-4`} aria-label="Imagem anterior (←)" title="Imagem anterior (←)">
                  {loading ? <Loader2 className="size-6 animate-spin" /> : <ChevronLeft className="size-7" />}
                </button>
              )}
              <img key={item.src} src={item.src} alt={item.title ?? ''} className="max-h-full max-w-full rounded object-contain shadow-2xl" />
              {(canPrev || canNext) && (
                <button type="button" onClick={next} disabled={!canNext} className={`${navBtn} right-2 sm:right-4`} aria-label="Próxima imagem (→)" title="Próxima imagem (→)">
                  <ChevronRight className="size-7" />
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </Ctx.Provider>
  );
}

export function useLightbox() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useLightbox fora do LightboxProvider');
  return c.open;
}
