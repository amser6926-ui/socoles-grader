/** Stored labels stay A/B. The screens say 1 and 2. */
export function variantPublicNumber(label: string | null | undefined): '1' | '2' | null {
    const key = (label || '').trim().toUpperCase();
    if (key === 'A' || key === '1') return '1';
    if (key === 'B' || key === '2') return '2';
    return null;
}

export interface VariantRef {
    id: string;
    label: string;
    title?: string | null;
}

export interface VariantGroup<T> {
    key: string;
    label: string | null;
    items: T[];
}

/**
 * Split assignment questions into variant A, variant B, then questions
 * that are not in a variant. A single unlabeled group means the assignment
 * has no variant membership to show.
 */
export function groupLinkedByVariant<T extends { variantId?: string | null; position?: number }>(
    linked: T[],
    variants: VariantRef[],
): VariantGroup<T>[] {
    const order = [...variants].sort((a, b) => a.label.localeCompare(b.label, 'en'));
    const known = new Map(order.map((v) => [v.id, v]));
    const buckets = new Map<string, T[]>();
    for (const item of linked) {
        const key = item.variantId && known.has(item.variantId) ? item.variantId : '';
        const list = buckets.get(key) || [];
        list.push(item);
        buckets.set(key, list);
    }
    for (const list of buckets.values()) list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

    const groups: VariantGroup<T>[] = [];
    for (const variant of order) {
        const items = buckets.get(variant.id) || [];
        if (!items.length) continue;
        groups.push({ key: variant.id, label: variant.title || variant.label, items });
    }
    const unassigned = buckets.get('') || [];
    if (unassigned.length) groups.push({ key: '', label: groups.length ? '' : null, items: unassigned });
    if (!groups.length) return [{ key: '', label: null, items: [] }];
    if (groups.length === 1 && groups[0].key === '') groups[0].label = null;
    return groups;
}
