import { NextResponse } from 'next/server';
import { initSchema, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { parseRosterText } from '@/lib/rosterImport';
import { upsertRosterStudent } from '@/lib/rosterWrite';
import { ensureStudentInvite } from '@/lib/issueInvite';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

function linkFor(token: string, req: Request) {
    const explicit = process.env.INVITE_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
    const origin = explicit ? String(explicit).replace(/\/$/, '') : new URL(req.url).origin;
    return `${origin}/invite/${encodeURIComponent(token)}`;
}

export async function POST(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const body = await req.json().catch(() => ({}));
        const parsed = parseRosterText(String(body?.text || ''));
        if (!parsed.rows.length) return NextResponse.json({ error: parsed.errors[0] || 'no rows', errors: parsed.errors }, { status: 400 });
        const rows = await withInstructorContext(payload.sub, async () => {
            const saved = [];
            for (const row of parsed.rows) {
                const student = await upsertRosterStudent(row);
                let link = '';
                if (student?.id && student.status !== 'Removed') {
                    const invite = await ensureStudentInvite(student.id);
                    link = linkFor(invite.token, req);
                }
                saved.push({ ...student, link });
            }
            return saved;
        });
        return NextResponse.json({ rows, errors: parsed.errors });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}
