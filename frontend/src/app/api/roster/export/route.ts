import { NextResponse } from 'next/server';
import { initSchema, query, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { ROSTER_EXPORT_HEADER, rosterExportLine } from '@/lib/rosterImport';
import { ensureStudentInvite } from '@/lib/issueInvite';
import type { RosterEntry } from '@/lib/types';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

function linkFor(token: string, req: Request) {
    const explicit = process.env.INVITE_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
    const origin = explicit ? String(explicit).replace(/\/$/, '') : new URL(req.url).origin;
    return `${origin}/invite/${encodeURIComponent(token)}`;
}

export async function GET(req: Request) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload || payload.role !== 'instructor') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const text = await withInstructorContext(payload.sub, async () => {
            const { rows } = await query<RosterEntry>(
                `SELECT id, name, status, last_name as "lastName", first_name as "firstName", patronymic,
                        personal_number as "personalNumber", group_number as "groupNumber"
                   FROM roster
                  WHERE owner_id = current_setting('app.current_instructor')::uuid
                    AND course_id = current_setting('app.current_course', true)::uuid
                    AND status <> 'Removed'
                    AND personal_number IS NOT NULL
                  ORDER BY group_number NULLS LAST, last_name NULLS LAST, first_name NULLS LAST`
            );
            const lines = [ROSTER_EXPORT_HEADER];
            for (const row of rows) {
                const invite = await ensureStudentInvite(row.id);
                lines.push(rosterExportLine({
                    lastName: row.lastName || '',
                    firstName: row.firstName || '',
                    patronymic: row.patronymic || '',
                    personalNumber: row.personalNumber || '',
                    groupNumber: row.groupNumber || '',
                    link: linkFor(invite.token, req),
                }));
            }
            return lines.join('\n') + '\n';
        });
        return new NextResponse(text, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'Content-Disposition': 'attachment; filename="studenty-ssylki.txt"',
            },
        });
    } catch (e) {
        return NextResponse.json({ error: (e as Error).message || 'failed' }, { status: 500 });
    }
}
