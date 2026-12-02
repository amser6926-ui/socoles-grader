import { NextRequest, NextResponse } from 'next/server';
import { initSchema, query, withCourseContext, withInstructorContext } from '@/lib/db';
import { parseAuthHeader, verifyJwt } from '@/lib/auth';
import { normalizePersonalNumber } from '@/lib/rosterImport';

let initialized = false;
async function ensureInit() { if (!initialized) { await initSchema(); initialized = true; } }

const TYPES: Record<string, string> = {
    'image/jpeg': 'image/jpeg',
    'image/png': 'image/png',
    'image/webp': 'image/webp',
};

export async function POST(req: NextRequest) {
    try {
        await ensureInit();
        const token = parseAuthHeader(req.headers.get('authorization') || undefined);
        const payload = token ? verifyJwt(token) : null;
        if (!payload || (payload.role !== 'instructor' && payload.role !== 'student')) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        if (payload.role === 'student') return NextResponse.json({ error: 'forbidden' }, { status: 403 });
        const form = await req.formData();
        const files = form.getAll('files').filter((item): item is File => item instanceof File);
        if (!files.length) return NextResponse.json({ error: 'files required' }, { status: 400 });
        const instructorId = payload.sub;
        const saved: string[] = [];
        const missed: string[] = [];
        await withInstructorContext(instructorId, async () => {
            for (const file of files.slice(0, 200)) {
                const type = TYPES[file.type] || (file.name.toLowerCase().endsWith('.png') ? 'image/png' : file.name.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg');
                if (!TYPES[type]) { missed.push(file.name); continue; }
                const bytes = Buffer.from(await file.arrayBuffer());
                if (!bytes.length || bytes.length > 500_000) { missed.push(file.name); continue; }
                const key = normalizePersonalNumber(file.name.replace(/\.[^.]+$/, ''));
                if (!key) { missed.push(file.name); continue; }
                const { rows } = await query<{ id: string }>(
                    `UPDATE roster SET photo=$2, photo_type=$3
                      WHERE personal_number=$1
                        AND status <> 'Removed'
                        AND owner_id = current_setting('app.current_instructor')::uuid
                        AND course_id IS NOT DISTINCT FROM NULLIF(current_setting('app.current_course', true), '')::uuid
                      RETURNING id`,
                    [key, bytes, type]
                );
                if (rows.length) saved.push(key);
                else missed.push(file.name);
            }
        });
        return NextResponse.json({ saved, missed });
    } catch (e: unknown) {
        return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 });
    }
}
