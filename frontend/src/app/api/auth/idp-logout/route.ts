import { NextRequest, NextResponse } from 'next/server';
import { auth, signOut as serverSignOut } from '@/auth';

// GET /api/auth/idp-logout
// Clears the local session. If a Keycloak session exists, ends it and returns to the app login screen.
// The post-logout URI is the configured origin only, so it can match the client allow-list exactly.
export async function GET(req: NextRequest) {
    try {
        const url = new URL(req.url);
        const configured = (process.env.KEYCLOAK_LOGOUT_REDIRECT_URI || process.env.NEXTAUTH_URL || `${url.protocol}//${url.host}/`).trim();
        const postLogout = configured.endsWith('/') ? configured : `${configured}/`;
        const session = await auth();
        const idToken = (session as { idToken?: string } | null)?.idToken;

        await serverSignOut({ redirect: false });
        if (!session) return NextResponse.redirect(postLogout);

        const issuer = process.env.KEYCLOAK_ISSUER_PUBLIC || process.env.KEYCLOAK_ISSUER;
        if (!issuer) return NextResponse.redirect(postLogout);

        const logoutUrl = new URL(issuer.replace(/\/$/, '') + '/protocol/openid-connect/logout');
        const clientId = process.env.KEYCLOAK_CLIENT_ID;
        if (clientId) logoutUrl.searchParams.set('client_id', clientId);
        if (idToken) logoutUrl.searchParams.set('id_token_hint', idToken);
        logoutUrl.searchParams.set('post_logout_redirect_uri', postLogout);
        return NextResponse.redirect(logoutUrl.toString());
    } catch {
        const url = new URL(req.url);
        const fallback = new URL('/', `${url.protocol}//${url.host}`).toString();
        return NextResponse.redirect(fallback);
    }
}
