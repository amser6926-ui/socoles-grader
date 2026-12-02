/** Default topic groups. An instructor may also keep their own names. Null means the question is not placed yet. */

export const QUESTION_TOPICS = [
    'CREATE / ALTER / DROP',
    'INSERT / UPDATE / DELETE',
    'SELECT',
    'GRANT / REVOKE',
] as const;

export type QuestionTopic = string;

export const UNASSIGNED_TOPIC = '';

export function normalizeTopic(value: unknown): string | null {
    if (value == null) return null;
    const text = String(value).trim().replace(/\s+/g, ' ');
    if (!text || text === UNASSIGNED_TOPIC) return null;
    return text.slice(0, 80);
}

export function isKnownTopic(value: unknown): boolean {
    if (value == null || String(value).trim() === '') return true;
    return normalizeTopic(value) !== null;
}

export interface TopicGroup<T> {
    topic: string | null;
    items: T[];
}

/** Default groups first, then saved names, then any other name already on a question. Empty saved groups stay visible. */
export function groupQuestionsByTopic<T extends { topic?: string | null; title?: string }>(questions: T[], extraTopics: string[] = []): TopicGroup<T>[] {
    const buckets = new Map<string, T[]>();
    const order: string[] = [];
    const addKey = (topic: string) => {
        if (buckets.has(topic)) return;
        buckets.set(topic, []);
        order.push(topic);
    };
    for (const topic of QUESTION_TOPICS) addKey(topic);
    for (const topic of extraTopics) {
        const name = normalizeTopic(topic);
        if (name) addKey(name);
    }
    buckets.set(UNASSIGNED_TOPIC, []);
    for (const question of questions) {
        const topic = normalizeTopic(question.topic);
        const key = topic || UNASSIGNED_TOPIC;
        if (topic && !buckets.has(topic)) addKey(topic);
        buckets.get(key)!.push(question);
    }
    const groups: TopicGroup<T>[] = order
        .filter((topic) => (buckets.get(topic) || []).length > 0 || extraTopics.some((item) => normalizeTopic(item) === topic))
        .map((topic) => ({ topic, items: buckets.get(topic) || [] }));
    const unassigned = buckets.get(UNASSIGNED_TOPIC) || [];
    if (unassigned.length) groups.push({ topic: null, items: unassigned });
    return groups;
}
