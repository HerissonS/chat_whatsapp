/**
 * Regras de edição de mensagem (as mesmas do WhatsApp):
 * - só mensagens enviadas pelo suporte (pelo sistema ou pelo celular), nunca do contato nem do bot;
 * - só texto ou legenda de foto/vídeo;
 * - até 15 minutos após o envio; mensagem apagada não pode ser editada.
 * O frontend repete estas regras para mostrar ou esconder a opção "Editar".
 */
export const EDIT_WINDOW_MS = 15 * 60 * 1000;
export const EDITABLE_TYPES: ReadonlySet<string> = new Set(['text', 'image', 'video']);
export const EDITABLE_ORIGINS: ReadonlySet<string> = new Set(['agent', 'phone']);

export interface EditableCheck {
  fromMe: boolean;
  origin: string;
  type: string;
  deleted: boolean;
  timestamp: Date;
}

/** Motivo pelo qual a mensagem não pode ser editada, ou `null` se pode. */
export function editBlockReason(m: EditableCheck, now = Date.now()): string | null {
  if (!m.fromMe || !EDITABLE_ORIGINS.has(m.origin)) return 'Só é possível editar mensagens enviadas pelo suporte.';
  if (m.deleted) return 'Mensagem apagada não pode ser editada.';
  if (!EDITABLE_TYPES.has(m.type)) return 'Só é possível editar texto ou legenda de foto e vídeo.';
  if (now - m.timestamp.getTime() > EDIT_WINDOW_MS) return 'O WhatsApp só permite editar até 15 minutos após o envio.';
  return null;
}
