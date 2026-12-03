import { useQuery } from '@tanstack/react-query';
import { Check, FileText, Paperclip, Pencil, SendHorizontal, Sticker, X } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Button, cx, IconButton, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { fileSize, phoneLabel } from '../lib/format';
import type { Message } from '../lib/types';
import { jidDigits, MENTION_RE, type Participant, participantLabel, resolveMentions, useMentionMap } from './mentions';

interface Mention {
  /** Como aparece na caixa (ex.: "@Maria Souza"). */
  label: string;
  jid: string;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Troca cada "@Nome" escolhido pelo "@<número>" que o WhatsApp espera e devolve os JIDs mencionados. */
function encodeMentions(text: string, mentions: Mention[]): { text: string; mentions: string[] } {
  const used = new Set<string>();
  let out = text;
  // Rótulos mais longos primeiro, para "@Ana Maria" não ser trocado como "@Ana".
  for (const m of [...mentions].sort((a, b) => b.label.length - a.label.length)) {
    if (!out.includes(m.label)) continue;
    out = out.split(m.label).join(`@${jidDigits(m.jid)}`);
    used.add(m.jid);
  }
  return { text: out, mentions: [...used] };
}

export interface ComposerHandle {
  attach: (file: File) => void;
  focus: () => void;
}

/**
 * Caixa de mensagem: Enter envia, Shift+Enter quebra linha.
 * Anexos por botão, arrastar e soltar (na área do chat) ou colar imagem (Ctrl+V).
 * Modo edição: o texto da mensagem vem para a caixa; Enter salva e Esc cancela (o rascunho volta).
 */
export const Composer = forwardRef<
  ComposerHandle,
  {
    disabled?: boolean;
    disabledReason?: string;
    replyTo: Message | null;
    onCancelReply: () => void;
    editing: Message | null;
    onCancelEdit: () => void;
    onSaveEdit: (text: string) => Promise<void>;
    onSendText: (text: string, mentions: string[]) => Promise<void>;
    onSendFile: (file: File, caption: string, asSticker: boolean, mentions: string[]) => Promise<void>;
    onSendSticker: (mediaId: number) => Promise<void>;
    maxMb: number;
    /** Participantes do grupo (para mencionar com @). Vazio fora de grupo. */
    participants?: Participant[];
  }
>(function Composer(
  { disabled, disabledReason, replyTo, onCancelReply, editing, onCancelEdit, onSaveEdit, onSendText, onSendFile, onSendSticker, maxMb, participants },
  ref,
) {
  const [asSticker, setAsSticker] = useState(false);
  const [stickers, setStickers] = useState(false);
  const stickerBox = useRef<HTMLDivElement>(null);
  const recent = useQuery({
    queryKey: ['stickers-recent'],
    queryFn: () => api.get<Array<{ mediaId: number }>>('stickers/recent'),
    enabled: stickers,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!stickers) return;
    const onDoc = (e: MouseEvent) => !stickerBox.current?.contains(e.target as Node) && setStickers(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setStickers(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [stickers]);

  const sendSticker = async (mediaId: number) => {
    setStickers(false);
    setSending(true);
    setError('');
    try {
      await onSendSticker(mediaId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  };
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Menções: ao digitar "@" em grupo, abre a lista de participantes.
  const mentionMap = useMentionMap(participants);
  const mentions = useRef<Mention[]>([]);
  const [picker, setPicker] = useState<{ start: number; query: string; index: number } | null>(null);
  const options = useMemo(() => {
    if (!picker || !participants?.length) return [];
    const q = norm(picker.query);
    const qd = picker.query.replace(/\D/g, '');
    return participants
      .filter((p) => !p.isMe && (norm(participantLabel(p)).includes(q) || (!!qd && !!p.phone?.includes(qd))))
      .slice(0, 300);
  }, [picker, participants]);

  const onTextChange = (value: string, caret: number) => {
    setText(value);
    if (!value) mentions.current = [];
    if (!participants?.length || editing) return setPicker(null);
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    setPicker(m ? { start: caret - m[2].length - 1, query: m[2], index: 0 } : null);
  };

  const pickMention = (p: Participant) => {
    if (!picker) return;
    const label = `@${participantLabel(p)}`;
    const end = picker.start + 1 + picker.query.length;
    const next = `${text.slice(0, picker.start)}${label} ${text.slice(end)}`;
    mentions.current = [...mentions.current.filter((m) => m.label !== label), { label, jid: p.jid }];
    setText(next);
    setPicker(null);
    const pos = picker.start + label.length + 1;
    requestAnimationFrame(() => {
      ta.current?.focus();
      ta.current?.setSelectionRange(pos, pos);
    });
  };

  const attach = (f: File) => {
    setError('');
    if (f.size > maxMb * 1024 * 1024) return setError(`Arquivo maior que ${maxMb} MB.`);
    setFile(f);
  };

  useImperativeHandle(ref, () => ({ attach, focus: () => ta.current?.focus() }));

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    if (replyTo) ta.current?.focus();
  }, [replyTo]);

  // Entrar/sair da edição: guarda o rascunho, coloca o texto da mensagem e devolve o rascunho ao terminar.
  const draft = useRef<string | null>(null);
  const editingId = editing?.id ?? null;
  useEffect(() => {
    if (editingId == null) {
      if (draft.current != null) setText(draft.current);
      draft.current = null;
      return;
    }
    if (draft.current == null) draft.current = text;
    // Menções do texto original aparecem com o nome; ao salvar, voltam para o número.
    const body = editing?.body ?? '';
    mentions.current = [...body.matchAll(MENTION_RE)]
      .map((m) => mentionMap?.get(m[1]))
      .filter((p): p is Participant => !!p)
      .map((p) => ({ label: `@${participantLabel(p)}`, jid: p.jid }));
    setText(resolveMentions(body, mentionMap));
    setPicker(null);
    setError('');
    requestAnimationFrame(() => {
      const el = ta.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [editingId]);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const saveEdit = async () => {
    const t = text.trim();
    if (!t) return setError('A mensagem não pode ficar vazia.');
    setSending(true);
    setError('');
    try {
      await onSaveEdit(encodeMentions(t, mentions.current).text);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
      ta.current?.focus();
    }
  };

  const send = async () => {
    if (sending || disabled) return;
    if (editing) return saveEdit();
    const t = text.trim();
    if (!t && !file) return;
    setSending(true);
    setError('');
    try {
      const out = encodeMentions(t, mentions.current);
      if (file) {
        await onSendFile(file, asSticker ? '' : out.text, asSticker, asSticker ? [] : out.mentions);
        setFile(null);
        setAsSticker(false);
        if (asSticker) return;
      } else {
        await onSendText(out.text, out.mentions);
      }
      setText('');
      mentions.current = [];
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
      ta.current?.focus();
    }
  };

  return (
    <div className="border-t border-border/40 bg-surface px-3 py-2 sm:px-4">
      {editing && (
        <div className="mb-2 flex items-start gap-2 rounded-app border-l-4 border-warning bg-warning/10 px-3 py-2 text-xs">
          <Pencil className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-text">Editando mensagem</div>
            <div className="truncate text-muted">{editing.body || (editing.type === 'text' ? '' : 'Sem legenda: o texto vai como legenda')}</div>
            <div className="text-muted">Enter salva · Esc cancela · o WhatsApp permite editar até 15 minutos após o envio</div>
          </div>
          <IconButton label="Cancelar edição" onClick={onCancelEdit} className="size-7">
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {replyTo && !editing && (
        <div className="mb-2 flex items-start gap-2 rounded-app border-l-4 border-primary bg-primary/5 px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-primary">Respondendo {replyTo.fromMe ? 'a você' : (replyTo.senderName ?? '')}</div>
            <div className="truncate text-muted">{replyTo.body ? resolveMentions(replyTo.body, mentionMap) : (replyTo.media?.name ?? `[${replyTo.type}]`)}</div>
          </div>
          <IconButton label="Cancelar resposta" onClick={onCancelReply} className="size-7">
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {file && !editing && (
        <div className="mb-2 flex items-center gap-3 rounded-app border border-border/50 bg-background p-2">
          {preview ? <img src={preview} alt="" className="size-14 rounded object-cover" /> : <FileText className="size-10 text-primary" />}
          <div className="min-w-0 flex-1 text-sm">
            <div className="truncate font-medium text-text">{file.name}</div>
            <div className="text-xs text-muted">
              {fileSize(file.size)} · {asSticker ? 'vai como figurinha (sem legenda)' : 'a mensagem abaixo vai como legenda'}
            </div>
            {/^image\/(png|jpeg|webp|gif)$/.test(file.type) && (
              <label className="mt-1 inline-flex cursor-pointer items-center gap-2 text-xs text-text">
                <input type="checkbox" checked={asSticker} onChange={(e) => setAsSticker(e.target.checked)} className="size-4 accent-[var(--color-primary)]" />
                Enviar como figurinha
              </label>
            )}
          </div>
          <IconButton
            label="Remover anexo"
            onClick={() => {
              setFile(null);
              setAsSticker(false);
            }}
          >
            <X className="size-4" />
          </IconButton>
        </div>
      )}
      {error && (
        <p role="alert" className="mb-2 text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex items-end gap-2">
        <IconButton label="Anexar arquivo" onClick={() => input.current?.click()} disabled={disabled || !!editing}>
          <Paperclip className="size-5" />
        </IconButton>
        <div ref={stickerBox} className="relative">
          <IconButton label="Figurinhas" onClick={() => setStickers((v) => !v)} disabled={disabled || !!editing} active={stickers} aria-expanded={stickers}>
            <Sticker className="size-5" />
          </IconButton>
          {stickers && (
            <div className="absolute bottom-12 left-0 z-30 w-80 rounded-app border border-border/50 bg-surface p-3 shadow-xl" role="dialog" aria-label="Figurinhas recentes">
              <div className="mb-2 text-xs font-semibold tracking-wide text-muted uppercase">Figurinhas recentes</div>
              {recent.isLoading && (
                <div className="flex justify-center p-4">
                  <Spinner />
                </div>
              )}
              {!recent.isLoading && !recent.data?.length && (
                <p className="p-2 text-sm text-muted">Nenhuma figurinha ainda. As figurinhas recebidas aparecem aqui. Para criar uma, anexe uma imagem e marque "Enviar como figurinha".</p>
              )}
              <div className="grid max-h-64 grid-cols-4 gap-2 overflow-y-auto">
                {recent.data?.map((s) => (
                  <button
                    key={s.mediaId}
                    type="button"
                    onClick={() => void sendSticker(s.mediaId)}
                    className="flex aspect-square items-center justify-center rounded-app p-1 hover:bg-text/5"
                    aria-label="Enviar figurinha"
                  >
                    <img src={`api/media/${s.mediaId}`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <input
          ref={input}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) attach(f);
            e.target.value = '';
          }}
        />
        <div className="relative flex min-w-0 flex-1">
        {picker && options.length > 0 && (
          <div
            role="listbox"
            aria-label="Mencionar participante"
            className="absolute bottom-full left-0 z-30 mb-2 max-h-72 w-80 max-w-full overflow-y-auto rounded-app border border-border/50 bg-surface p-1 shadow-xl"
          >
            <div className="sticky -top-1 -mx-1 -mt-1 bg-surface px-4 pt-2 pb-1 text-xs text-muted">
              {options.length} {options.length === 1 ? 'participante' : 'participantes'} · ↑↓ escolhe · Enter confirma · Esc fecha
            </div>
            {options.map((p, i) => (
              <button
                key={p.jid}
                type="button"
                role="option"
                aria-selected={i === picker.index}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickMention(p);
                }}
                ref={i === picker.index ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                onMouseEnter={() => setPicker({ ...picker, index: i })}
                className={cx('flex w-full items-center gap-3 rounded px-3 py-2 text-left', i === picker.index ? 'bg-primary/10' : 'hover:bg-text/5')}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                  {participantLabel(p).replace(/[^\p{L}\d]/gu, '').slice(0, 2).toUpperCase() || '@'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-text">{participantLabel(p)}</span>
                  {p.name && p.phone && (
                    <span className="block truncate text-xs text-muted">
                      {phoneLabel(p.phone)}
                      {!p.saved && ' · não salvo'}
                    </span>
                  )}
                  {!p.name && <span className="block truncate text-xs text-muted">não salvo</span>}
                </span>
                {p.admin && <span className="shrink-0 text-[11px] text-muted">admin</span>}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={ta}
          rows={1}
          value={text}
          disabled={disabled}
          maxLength={4000}
          placeholder={
            disabled ? disabledReason : editing ? 'Novo texto' : file ? (asSticker ? 'Figurinhas não têm legenda' : 'Legenda (opcional)') : 'Digite uma mensagem'
          }
          aria-label={editing ? 'Editar mensagem' : 'Mensagem'}
          onChange={(e) => onTextChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onBlur={() => setPicker(null)}
          onPaste={(e) => {
            const f = editing ? undefined : Array.from(e.clipboardData.files)[0];
            if (f) {
              e.preventDefault();
              attach(f);
            }
          }}
          onKeyDown={(e) => {
            if (picker && options.length > 0) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const d = e.key === 'ArrowDown' ? 1 : options.length - 1;
                setPicker({ ...picker, index: (picker.index + d) % options.length });
                return;
              }
              if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
                e.preventDefault();
                pickMention(options[Math.min(picker.index, options.length - 1)]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setPicker(null);
                return;
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
            if (e.key === 'Escape' && editing) {
              e.preventDefault();
              onCancelEdit();
            } else if (e.key === 'Escape' && replyTo) onCancelReply();
          }}
          className={cx(
            'max-h-44 min-h-10 w-full flex-1 resize-none rounded-app border border-border/60 bg-background px-3 py-2 text-sm text-text placeholder:text-muted/70 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none disabled:opacity-60',
          )}
        />
        </div>
        <Button
          onClick={() => void send()}
          loading={sending}
          disabled={disabled || (!text.trim() && (!file || !!editing))}
          aria-label={editing ? 'Salvar edição' : 'Enviar'}
          title={editing ? 'Salvar edição' : undefined}
          className="size-10 px-0"
        >
          {!sending && (editing ? <Check className="size-5" /> : <SendHorizontal className="size-5" />)}
        </Button>
      </div>
    </div>
  );
});
