import type { Metadata } from 'next';
import { CssBaseline, ThemeProvider } from '@mui/material';
import theme from '@/theme/theme';
import 'katex/dist/katex.min.css';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v14-appRouter';
import { AuthBootClient } from './AuthBootClient';

export const metadata: Metadata = {
  title: 'SAQML test',
  description: 'Система проверки SQL для студентов и преподавателей',
  icons: {
    icon: [
      { url: '/icons/postgresql-elephant.png', type: 'image/png' }
    ],
    shortcut: ['/icons/postgresql-elephant.png']
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <link rel="icon" type="image/png" href="/icons/postgresql-elephant.png" />
      </head>
      <body>
        <AppRouterCacheProvider options={{ key: 'mui' }}>
          <ThemeProvider theme={theme}>
            <CssBaseline />
            <AuthBootClient>{children}</AuthBootClient>
          </ThemeProvider>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
