/** Field types for every synced kind. Names match the hub's tables; tests/contract.test.ts compares the two. */
export type FieldType = 'text' | 'int' | 'real' | 'bool' | 'json';

export const SCHEMA = {
  item: {
    kind: 'text', title: 'text', body: 'text', summary: 'text', category: 'text', status: 'text', error: 'text',
    source_url: 'text', occurred_at: 'int', lang: 'text', engine: 'text', extraction: 'json', reviewed: 'bool', created_at: 'int',
  },
  attachment: {
    item_id: 'text', name: 'text', mime: 'text', size: 'int', sha256: 'text', pages: 'int', duration_ms: 'int', ord: 'int',
    uploaded: 'bool', created_at: 'int',
  },
  chunk: {
    item_id: 'text', ord: 'int', page: 'int', section: 'text', text: 'text', source: 'text', confidence: 'real', t0: 'int', t1: 'int',
    embedding: 'text', embed_model: 'text', created_at: 'int',
  },
  suggestion: {
    item_id: 'text', type: 'text', payload: 'json', quote: 'text', confidence: 'real', origin: 'text', state: 'text', created_at: 'int',
  },
  fact: {
    item_id: 'text', label: 'text', value: 'text', vtype: 'text', norm: 'text', quote: 'text', origin: 'text', state: 'text', created_at: 'int',
  },
  entity: { name: 'text', type: 'text', created_at: 'int' },
  mention: { item_id: 'text', entity_id: 'text', origin: 'text', created_at: 'int' },
  task: {
    item_id: 'text', title: 'text', notes: 'text', priority: 'int', category: 'text', due_date: 'text', due_time: 'text',
    remind_at: 'int', recurrence: 'text', done_at: 'int', series_id: 'text', created_at: 'int',
  },
  expense: {
    item_id: 'text', merchant: 'text', amount_minor: 'int', currency: 'text', category: 'text', spent_on: 'text', note: 'text', created_at: 'int',
  },
  subscription: {
    item_id: 'text', name: 'text', amount_minor: 'int', currency: 'text', period: 'text', next_renewal: 'text', remind_days: 'int',
    active: 'bool', created_at: 'int',
  },
  conversation: { title: 'text', updated_at: 'int', created_at: 'int' },
  message: {
    conversation_id: 'text', role: 'text', content: 'text', citations: 'json', engine: 'text', state: 'text', created_at: 'int',
  },
} as const satisfies Record<string, Record<string, FieldType>>;

export type Kind = keyof typeof SCHEMA;
export const KINDS = Object.keys(SCHEMA) as Kind[];
/** Rows that are part of a parent and are deleted with it. */
export const CHILDREN: Partial<Record<Kind, [Kind, string][]>> = {
  item: [['attachment', 'item_id'], ['chunk', 'item_id'], ['suggestion', 'item_id'], ['fact', 'item_id'], ['mention', 'item_id']],
  entity: [['mention', 'entity_id']],
  conversation: [['message', 'conversation_id']],
};

interface Row { id: string; created_at: number }
export type ItemKind = 'note' | 'voice' | 'photo' | 'document' | 'link';
export type ItemStatus = 'ready' | 'queued' | 'processing' | 'failed';
export interface Item extends Row {
  kind: ItemKind; title: string; body: string; summary: string; category: string; status: ItemStatus; error: string | null;
  source_url: string | null; occurred_at: number | null; lang: string | null; engine: string | null;
  extraction: unknown; reviewed: boolean | null;
}
export interface Attachment extends Row {
  item_id: string; name: string; mime: string; size: number; sha256: string; pages: number | null; duration_ms: number | null;
  ord: number; uploaded: boolean | null;
}
export interface Chunk extends Row {
  item_id: string; ord: number; page: number | null; section: string | null; text: string; source: 'text' | 'ocr' | 'transcript' | 'table';
  confidence: number | null; t0: number | null; t1: number | null; embedding: string | null; embed_model: string | null;
}
export type Origin = 'rules' | 'llm' | 'user';
export interface TaskPayload { title: string; due_date: string | null; due_time: string | null }
export interface ExpensePayload { merchant: string; amount_minor: number; currency: string | null; spent_on: string | null; category: string }
export interface SubscriptionPayload { name: string; amount_minor: number; currency: string | null; period: Period; next_renewal: string | null }
export type SuggestionBody =
  | { type: 'task'; payload: TaskPayload }
  | { type: 'expense'; payload: ExpensePayload }
  | { type: 'subscription'; payload: SubscriptionPayload };
export type Suggestion = Row & SuggestionBody & {
  item_id: string | null; quote: string; confidence: number | null; origin: Origin; state: 'pending' | 'accepted' | 'dismissed';
};
export interface Fact extends Row {
  item_id: string; label: string; value: string; vtype: 'date' | 'money' | 'text'; norm: string | null; quote: string;
  origin: Origin; state: 'unverified' | 'confirmed' | 'rejected';
}
export type EntityType = 'person' | 'org' | 'place' | 'topic';
export interface Entity extends Row { name: string; type: EntityType }
export interface Mention extends Row { item_id: string; entity_id: string; origin: Origin }
/** Topics for tasks. All of them are also topics of saved items, so one filter fits both. */
export const TASK_TOPICS = ['home', 'work', 'personal', 'health', 'finance', 'education', 'travel'];
export type Recurrence = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';
export interface Task extends Row {
  item_id: string | null; title: string; notes: string; priority: number; category: string; due_date: string | null; due_time: string | null;
  remind_at: number | null; recurrence: Recurrence | null; done_at: number | null; series_id: string | null;
}
export interface Expense extends Row {
  item_id: string | null; merchant: string; amount_minor: number; currency: string; category: string; spent_on: string | null; note: string;
}
export type Period = 'weekly' | 'monthly' | 'yearly';
export interface Subscription extends Row {
  item_id: string | null; name: string; amount_minor: number; currency: string; period: Period; next_renewal: string | null;
  remind_days: number | null; active: boolean;
}
export interface Conversation extends Row { title: string; updated_at: number | null }
export interface Citation { n: number; kind: Kind; id: string; item_id: string | null; label: string; page: number | null; t0: number | null; quote: string }
/** The notes whose words an answer repeats. One that only names an accepted task, which outlives its note, does not count. */
export const quotedItems = (citations: unknown): string[] => (Array.isArray(citations) ? (citations as Citation[]) : []).filter((c) => c.item_id && (c.kind === 'item' || c.kind === 'chunk')).map((c) => c.item_id!);
export type AnswerState = 'grounded' | 'unverified' | 'no_evidence' | 'data' | 'action' | 'error';
export interface Message extends Row {
  conversation_id: string; role: 'user' | 'assistant'; content: string; citations: Citation[] | null; engine: string | null; state: AnswerState | null;
}
export interface RowOf {
  item: Item; attachment: Attachment; chunk: Chunk; suggestion: Suggestion; fact: Fact; entity: Entity; mention: Mention; task: Task;
  expense: Expense; subscription: Subscription; conversation: Conversation; message: Message;
}
