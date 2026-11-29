import { NextRequest, NextResponse } from 'next/server';
import { initSchema, withCourseContext, withInstructorContext, query } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import type { InviteResponse } from '@/lib/types';
import { sendInviteEmail } from '@/lib/email';
import { issueStudentInvite } from '@/lib/issueInvite';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

function makeLink(token: string, req: NextRequest) {
    // 1) Explicit override from env 
    const explicit = process.env.INVITE_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || process.env.SITE_URL;
    if (explicit) {
        const base = String(explicit).replace(/\/$/, '');
        return `${base}/invite/${encodeURIComponent(token)}`;
    }
    // 2) Respect proxy headers if present
    const xfProto = req.headers.get('x-forwarded-proto');
    const xfHost = req.headers.get('x-forwarded-host') || req.headers.get('host');
    if (xfProto && xfHost) {
        return `${xfProto}://${xfHost}/invite/${encodeURIComponent(token)}`;
    }
    // 3) Fallback to the request URL origin
    const url = new URL(req.url);
    const base = `${url.protocol}//${url.host}`;
    return `${base}/invite/${encodeURIComponent(token)}`;
}

export async function GET(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });

        // Determine instructor context and allow TA access if evaluator
        const url = new URL(req.url);
        const rosterId = url.searchParams.get('rosterId');
        const requestedCourseId = url.searchParams.get('courseId');
        let contextInstructorId: string | null = null;
        let contextCourseId: string | null = null;
        if (payload.role === 'instructor') {
            contextInstructorId = payload.sub;
            contextCourseId = requestedCourseId ? String(requestedCourseId) : null;
        } else if (payload.role === 'student' && payload.instructorId) {
            const instructorId = String(payload.instructorId);
            const meId = String(payload.sub);
            contextCourseId = (payload.courseId ? String(payload.courseId) : null);
            const run = <T>(fn: () => Promise<T>) => contextCourseId
                ? withCourseContext(instructorId, contextCourseId, fn)
                : withInstructorContext(instructorId, fn);
            const { rows: me } = await run(() => query<{ evaluator: boolean }>(
                `SELECT evaluator FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`,
                [meId]
            ));
            if (!me.length || !me[0].evaluator) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            contextInstructorId = instructorId;
        } else {
            return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        }

        const rows = await (contextCourseId
            ? withCourseContext(contextInstructorId!, contextCourseId, async () => {
                if (rosterId) {
                    // Return only the most recent active invite for this roster (unused and unexpired preferred; allow expired if none)
                    const active = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt"
                     FROM invites i
                     WHERE i.owner_id = current_setting('app.current_instructor')::uuid AND i.roster_id=$1 AND i.used_at IS NULL
                     ORDER BY i.created_at DESC
                     LIMIT 1`,
                        [rosterId]
                    );
                    if (active.rows.length) return active.rows;
                    const anyLast = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt"
                     FROM invites i
                     WHERE i.owner_id = current_setting('app.current_instructor')::uuid AND i.roster_id=$1
                     ORDER BY i.created_at DESC
                     LIMIT 1`,
                        [rosterId]
                    );
                    return anyLast.rows;
                } else {
                    const all = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt" 
                     FROM invites i WHERE i.owner_id = current_setting('app.current_instructor')::uuid ORDER BY i.created_at DESC LIMIT 200`
                    );
                    return all.rows;
                }
            })
            : withInstructorContext(contextInstructorId!, async () => {
                if (rosterId) {
                    const active = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt"
                         FROM invites i
                         WHERE i.owner_id = current_setting('app.current_instructor')::uuid AND i.roster_id=$1 AND i.used_at IS NULL
                         ORDER BY i.created_at DESC
                         LIMIT 1`,
                        [rosterId]
                    );
                    if (active.rows.length) return active.rows;
                    const anyLast = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt"
                         FROM invites i
                         WHERE i.owner_id = current_setting('app.current_instructor')::uuid AND i.roster_id=$1
                         ORDER BY i.created_at DESC
                         LIMIT 1`,
                        [rosterId]
                    );
                    return anyLast.rows;
                } else {
                    const all = await query<any>(
                        `SELECT i.id, i.roster_id as "rosterId", i.token, i.email, i.name, i.expires_at as "expiresAt", i.used_at as "usedAt" 
                         FROM invites i WHERE i.owner_id = current_setting('app.current_instructor')::uuid ORDER BY i.created_at DESC LIMIT 200`
                    );
                    return all.rows;
                }
            }));
        const list: InviteResponse[] = rows.map((r: any) => ({ ...r, link: makeLink(r.token, req) }));
        return NextResponse.json(list);
    } catch (e: any) {
        return NextResponse.json({ error: e.message || 'failed' }, { status: 500 });
    }
}

export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        if (!token) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
        const payload = verifyJwt(token);
        if (!payload) return NextResponse.json({ error: 'invalid token' }, { status: 401 });

        const body = await req.json().catch(() => ({}));
        const { rosterId, expiresInDays, courseId, reset } = body || {};
        if (!rosterId) return NextResponse.json({ error: 'rosterId required' }, { status: 400 });

        // Determine instructor context. Instructors can create invites directly.
        // TAs (student role with evaluator=true) can create invites under their instructor.
        let contextInstructorId: string | null = null;
        let contextCourseId: string | null = null;
        if (payload.role === 'instructor') {
            contextInstructorId = payload.sub;
            contextCourseId = courseId ? String(courseId) : null;
        } else if (payload.role === 'student' && payload.instructorId) {
            const instructorId = String(payload.instructorId);
            const meId = String(payload.sub);
            contextCourseId = (payload.courseId ? String(payload.courseId) : null);
            // Verify the caller is a TA for this instructor
            const run = <T>(fn: () => Promise<T>) => contextCourseId
                ? withCourseContext(instructorId, contextCourseId, fn)
                : withInstructorContext(instructorId, fn);
            const { rows: me } = await run(() => query<{ evaluator: boolean }>(
                `SELECT evaluator FROM roster WHERE id=$1 AND owner_id = current_setting('app.current_instructor')::uuid LIMIT 1`,
                [meId]
            ));
            if (!me.length || !me[0].evaluator) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
            contextInstructorId = instructorId;
        } else {
            return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        }

        const exp = Number(expiresInDays) > 0 ? Number(expiresInDays) : 14;
        const issue = () => issueStudentInvite(String(rosterId), { reset: !!reset, expiresDays: exp });
        const rows = await (contextCourseId
            ? withCourseContext(contextInstructorId!, contextCourseId, async () => [await issue()])
            : withInstructorContext(contextInstructorId!, async () => [await issue()]));

        const row = rows[0];
        const link = makeLink(row.token, req);
        // Fetch a human-readable course name for the invite email
        let className = '';
        try {
            if (contextCourseId) {
                const c = await query<{ name: string }>(`SELECT name FROM courses WHERE id=$1 LIMIT 1`, [contextCourseId]);
                className = c.rows[0]?.name?.trim() || 'your course';
            } else {
                const settingsRes = await query<{ course_name: string }>(
                    `SELECT course_name FROM instructor_settings WHERE instructor_id = $1 LIMIT 1`,
                    [contextInstructorId]
                );
                className = settingsRes.rows[0]?.course_name?.trim() || 'your course';
            }
        } catch {
            className = 'your course';
        }
        const canMail = typeof row.email === 'string' && row.email.includes('@');
        const emailResult = canMail ? await sendInviteEmail({ to: row.email as string, name: row.name, link, className }) : { sent: false };
        const resp: InviteResponse & { emailSent: boolean } = { ...row, link, emailSent: !!emailResult.sent };
        return NextResponse.json(resp, { status: 201 });
    } catch (e: any) {
        return NextResponse.json({ error: e.message || 'failed' }, { status: 500 });
    }
}
