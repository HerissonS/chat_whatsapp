import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useMemo } from 'react';
import { api } from '../lib/api';
import { phoneLabel } from '../lib/format';

/** Participante do grupo. `jid` é o identificador usado na menção (LID ou telefone). */
export interface Participant {
  jid: string;
  phone: string | null;
  name: string | null;
  /** Nome vem da agenda do sistema; se falso, é o nome de perfil do WhatsApp. */
  saved: boolean;
  isMe: boolean;
  admin: boolean;
}

/** Número que aparece no texto da menção (`@<número>`): parte do JID antes do `@`. */
export function jidDigits(jid: string): string {
  return jid.split('@')[0].split(':')[0];
}

/**
 * Nome para mostrar: "Você", o nome da agenda, "~Nome" (nome de perfil de quem não está salvo, como no celular)
 * ou o telefone formatado. Sem nome nem telefone (o WhatsApp esconde o número), usa o final do identificador.
 */
export function participantLabel(p: Pick<Participant, 'jid' | 'name' | 'phone' | 'isMe' | 'saved'>): string {
  if (p.isMe) return 'Você';
  if (p.name) return p.saved ? p.name : `~${p.name}`;
  if (p.phone) return phoneLabel(p.phone);
  return `Participante ${jidDigits(p.jid).slice(-4)}`;
}

export type MentionMap = Map<string, Participant>;

/**
 * Participantes do grupo (somente em conversa de grupo).
 * Com `cachedOnly`, só usa o que já foi carregado (ex.: lista de conversas, sem consultar o WhatsApp para cada grupo).
 */
export function useParticipants(conversationId: number | null, isGroup: boolean, cachedOnly = false) {
  return useQuery({
    queryKey: ['participants', conversationId],
    queryFn: () => api.get<Participant[]>(`conversations/${conversationId}/participants`),
    enabled: !!conversationId && isGroup && !cachedOnly,
    staleTime: 5 * 60_000,
  });
}

/** Mapa número → participante, pelo LID e pelo telefone (a menção pode vir com qualquer um dos dois). */
export function useMentionMap(participants: Participant[] | undefined): MentionMap | null {
  return useMemo(() => {
    if (!participants?.length) return null;
    const map: MentionMap = new Map();
    for (const p of participants) {
      map.set(jidDigits(p.jid), p);
      if (p.phone) map.set(p.phone, p);
    }
    return map;
  }, [participants]);
}

/** Menções da conversa aberta, para o texto das mensagens mostrar nomes no lugar dos números. */
export const MentionContext = createContext<MentionMap | null>(null);

export function useMentions(): MentionMap | null {
  return useContext(MentionContext);
}

export const MENTION_RE = /@(\d{5,25})\b/g;

/** Troca `@<número>` pelo `@nome` (texto simples, ex.: citação e prévias). */
export function resolveMentions(text: string, map: MentionMap | null): string {
  if (!map) return text;
  return text.replace(MENTION_RE, (all, d: string) => {
    const p = map.get(d);
    return p ? `@${participantLabel(p)}` : all;
  });
}
