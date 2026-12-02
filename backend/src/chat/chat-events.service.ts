import { Injectable } from '@nestjs/common';
import { RealtimeService } from '../realtime/realtime.service.js';
import { ChatRepository } from './chat.repository.js';

/** Publica alterações de mensagens e conversas para os navegadores do setor. */
@Injectable()
export class ChatEventsService {
  constructor(
    private readonly chat: ChatRepository,
    private readonly realtime: RealtimeService,
  ) {}

  async message(departmentId: number, messageId: number): Promise<void> {
    const dto = await this.chat.message(messageId);
    if (!dto) return;
    // Contexto para o navegador decidir se toca som/notifica (conversa silenciada, grupos silenciados, responsável).
    const ctx = await this.chat.db
      .selectFrom('conversations as cv')
      .innerJoin('contacts as ct', 'ct.id', 'cv.contact_id')
      .innerJoin('departments as d', 'd.id', 'cv.department_id')
      .leftJoin('tickets as t', 't.id', 'cv.open_ticket_id')
      .select(['ct.is_group', 'd.mute_groups', 't.assignee_id'])
      .where('cv.id', '=', dto.conversationId)
      .executeTakeFirst();
    this.realtime.toDepartment(departmentId, 'message:upsert', {
      ...dto,
      notify: { departmentId, isGroup: !!ctx?.is_group, groupsMuted: !!ctx?.mute_groups, assigneeId: ctx?.assignee_id ?? null },
    });
  }

  /** Conversa vazia descartada: os navegadores retiram ela das listas. */
  removed(departmentId: number, conversationId: number): void {
    this.realtime.toDepartment(departmentId, 'conversation:removed', { id: conversationId });
  }

  async conversation(departmentId: number, conversationId: number): Promise<void> {
    const dto = await this.chat.conversationSummary(conversationId);
    if (dto) this.realtime.toDepartment(departmentId, 'conversation:upsert', dto);
  }
}
