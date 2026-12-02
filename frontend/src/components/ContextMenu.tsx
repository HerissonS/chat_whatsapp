import { type MouseEvent as RMouseEvent, type ReactNode, type TouchEvent as RTouchEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './ui';

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  danger?: boolean;
  /** Linha separadora antes do item. */
  separator?: boolean;
}

export interface MenuPosition {
  x: number;
  y: number;
}

/**
 * Menu de contexto (botão direito ou toque longo).
 * Fica dentro da tela, fecha com Esc, clique fora, rolagem ou troca de janela e navega pelas setas do teclado.
 */
export function ContextMenu({
  at,
  items,
  header,
  label,
  onClose,
}: {
  at: MenuPosition;
  items: MenuItem[];
  /** Conteúdo acima dos itens (ex.: reações rápidas). */
  header?: ReactNode;
  label: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<MenuPosition>(at);

  // Ajusta para não sair da tela (abre para a esquerda/para cima quando falta espaço).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const m = 8;
    setPos({
      x: at.x + width + m > window.innerWidth ? Math.max(m, at.x - width) : at.x,
      y: at.y + height + m > window.innerHeight ? Math.max(m, at.y - height) : at.y,
    });
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  }, [at]);

  useEffect(() => {
    const onDown = (e: Event) => !ref.current?.contains(e.target as Node) && onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Não deixa o Esc fechar também a conversa aberta.
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
      const i = all.indexOf(document.activeElement as HTMLElement);
      all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus();
    };
    const close = () => onClose();
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('touchstart', onDown, true);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('touchstart', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      style={{ left: pos.x, top: pos.y }}
      className="fixed z-[60] min-w-52 rounded-app border border-border/50 bg-surface p-1 shadow-xl"
      onContextMenu={(e) => e.preventDefault()}
    >
      {header}
      {items.map((it) => (
        <div key={it.label}>
          {it.separator && <div className="my-1 h-px bg-border/50" />}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              it.onClick();
            }}
            className={cx(
              'flex w-full items-center gap-3 rounded px-3 py-2 text-left text-sm outline-none focus-visible:bg-text/5',
              it.danger ? 'text-danger hover:bg-danger/10' : 'text-text hover:bg-text/5',
            )}
          >
            {it.icon && <span className={cx('shrink-0', it.danger ? 'text-danger' : 'text-muted')}>{it.icon}</span>}
            {it.label}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/**
 * Abre o menu pelo botão direito e, em telas de toque, segurando o dedo (o iOS não dispara o evento de menu).
 * Se houver texto selecionado dentro do elemento, deixa o menu do navegador (copiar seleção).
 */
export function useContextMenu() {
  const [at, setAt] = useState<MenuPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Depois do toque longo, o navegador ainda dispara o clique ao soltar o dedo: ignora esse clique.
  const longPressed = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const bind = {
    onContextMenu: (e: RMouseEvent) => {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && e.currentTarget.contains(sel.anchorNode)) return;
      e.preventDefault();
      clear();
      setAt({ x: e.clientX, y: e.clientY });
    },
    onTouchStart: (e: RTouchEvent) => {
      const t = e.touches[0];
      clear();
      longPressed.current = false;
      timer.current = setTimeout(() => {
        longPressed.current = true;
        setAt({ x: t.clientX, y: t.clientY });
      }, 550);
    },
    onClickCapture: (e: RMouseEvent) => {
      if (!longPressed.current) return;
      longPressed.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    onTouchMove: clear,
    onTouchEnd: clear,
    onTouchCancel: clear,
  };
  const close = useCallback(() => setAt(null), []);
  return { at, bind, open: setAt, close };
}
