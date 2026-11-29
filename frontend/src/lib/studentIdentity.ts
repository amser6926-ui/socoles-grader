/** Stable keys for a student. Personal number is the login key; older rows may still be stored under email or name. */

export interface IdentityParts {
    id?: string | null;
    email?: string | null;
    name?: string | null;
    personalNumber?: string | null;
}

export function identityKeys(parts: IdentityParts): string[] {
    const values = [parts.personalNumber, parts.email, parts.name, parts.id]
        .map((v) => (v || '').trim())
        .filter(Boolean);
    return [...new Set(values)];
}

/**
 * Keep new submissions on a key that already holds a draw or a grade.
 * Otherwise use the personal number so history is not split and not overwritten.
 */
export function chooseStudentKey(parts: IdentityParts & { canonical: string }, used: string[]): string {
    const keys = new Set(identityKeys(parts));
    for (const value of used) {
        const text = (value || '').trim();
        if (text && keys.has(text)) return text;
    }
    return (parts.canonical || parts.personalNumber || parts.email || parts.name || '').trim();
}
