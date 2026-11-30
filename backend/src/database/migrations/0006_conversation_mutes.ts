import { sql, type Kysely } from 'kysely';

/**
 * Silenciar notificações:
 * - conversation_mutes: conversas que cada usuário silenciou (até uma data, ou para sempre quando muted_until é nulo);
 * - departments.mute_groups: a caixa de entrada não notifica mensagens de grupos (vale para todos os atendentes).
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('conversation_mutes')
    .addColumn('user_id', 'integer', (c) => c.unsigned().notNull().references('users.id').onDelete('cascade'))
    .addColumn('conversation_id', 'integer', (c) => c.unsigned().notNull().references('conversations.id').onDelete('cascade'))
    .addColumn('muted_until', sql`datetime(3)`)
    .addColumn('created_at', sql`datetime(3)`, (c) => c.notNull().defaultTo(sql`CURRENT_TIMESTAMP(3)`))
    .addPrimaryKeyConstraint('pk_conversation_mutes', ['user_id', 'conversation_id'])
    .modifyEnd(sql`ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
    .execute();
  await db.schema
    .alterTable('departments')
    .addColumn('mute_groups', sql`tinyint(1)`, (c) => c.notNull().defaultTo(0))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('departments').dropColumn('mute_groups').execute();
  await db.schema.dropTable('conversation_mutes').execute();
}
