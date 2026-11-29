/** Fixed topic groups for the question bank. Null means the question is not placed yet. */

export const QUESTION_TOPICS = [
    'CREATE / ALTER / DROP',
    'INSERT / UPDATE / DELETE',
    'SELECT',
    'GRANT / REVOKE',
] as const;

export type QuestionTopic = (typeof QUESTION_TOPICS)[number];

export const UNASSIGNED_TOPIC = '';

export function normalizeTopic(value: unknown): QuestionTopic | null {
    if (value == null) return null;
    const text = String(value).trim();
    if (!text || text === UNASSIGNED_TOPIC) return null;
    return (QUESTION_TOPICS as readonly string[]).includes(text) ? text as QuestionTopic : null;
}

export function isKnownTopic(value: unknown): boolean {
    if (value == null || String(value).trim() === '') return true;
    return normalizeTopic(value) !== null && (QUESTION_TOPICS as readonly string[]).includes(String(value).trim());
}

export interface TopicGroup<T> {
    topic: QuestionTopic | null;
    items: T[];
}

export function groupQuestionsByTopic<T extends { topic?: string | null; title?: string }>(questions: T[]): TopicGroup<T>[] {
    const buckets = new Map<string, T[]>();
    for (const topic of QUESTION_TOPICS) buckets.set(topic, []);
    buckets.set(UNASSIGNED_TOPIC, []);
    for (const question of questions) {
        const topic = normalizeTopic(question.topic);
        const key = topic || UNASSIGNED_TOPIC;
        const list = buckets.get(key) || buckets.get(UNASSIGNED_TOPIC)!;
        list.push(question);
    }
    const groups: TopicGroup<T>[] = QUESTION_TOPICS.map((topic) => ({ topic, items: buckets.get(topic) || [] }));
    const unassigned = buckets.get(UNASSIGNED_TOPIC) || [];
    if (unassigned.length) groups.push({ topic: null, items: unassigned });
    return groups.filter((g) => g.items.length > 0);
}
