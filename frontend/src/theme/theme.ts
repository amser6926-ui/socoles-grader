// src/theme/theme.ts
'use client';
import { createTheme, darken } from '@mui/material/styles';
import { ruRU } from '@mui/material/locale';
import { ruRU as ruRUPickers } from '@mui/x-date-pickers/locales';
import dayjs from 'dayjs';
import 'dayjs/locale/ru';

dayjs.locale('ru');

const theme = createTheme({
    palette: {
        mode: 'light',
        // Blue-centric palette
        primary: { light: '#4FC3F7', main: '#1565C0', dark: '#0B1F3A', contrastText: '#ffffff' },
        secondary: { light: '#B3E5FC', main: '#4FC3F7', dark: '#1565C0', contrastText: '#0B1F3A' },
        info: { light: '#B3E5FC', main: '#1565C0', dark: '#0B1F3A', contrastText: '#ffffff' },
        background: { default: '#f3f8fd', paper: '#ffffff' },
        divider: 'rgba(21, 101, 192, 0.18)',
        // keep semantic colors for meaning but they will be less visually dominant next to blues
        success: { main: '#15803d' },
        warning: { main: '#d97706' },
        error: { main: '#dc2626' },
    },
    shape: { borderRadius: 3 },
    typography: {
        fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif',
    },
    components: {
        MuiPaper: {
            defaultProps: { elevation: 0 },
            styleOverrides: {
                root: {
                    border: '1px solid rgba(21, 101, 192, 0.12)',
                    boxShadow: '0 6px 20px rgba(11, 31, 58, 0.08)',
                },
            },
        },
        MuiCardHeader: {
            styleOverrides: { root: { padding: '12px 16px' }, title: { fontSize: 14, fontWeight: 600 } },
        },
        MuiCardContent: { styleOverrides: { root: { padding: 16 } } },
        MuiCardActions: { styleOverrides: { root: { padding: 12 } } },

        // Compact table density
        MuiTableCell: {
            styleOverrides: {
                root: { paddingTop: 8, paddingBottom: 8 },
                head: { fontWeight: 600, background: '#e3f2fd' },
            },
        },

        // Default all text inputs to outlined style
        MuiTextField: { defaultProps: { variant: 'outlined', size: 'small' } },
        // Gentle outlined input styling
        MuiOutlinedInput: {
            styleOverrides: {
                root: ({ theme }) => ({
                    borderRadius: 5,
                    '& .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.divider,
                    },
                    '&:hover .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.primary.light,
                    },
                    '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.primary.main,
                        borderWidth: 2,
                    },
                }),
                input: { paddingTop: 12, paddingBottom: 12 },
            },
        },

        // Chips used for tiny icon backgrounds
        MuiChip: {
            styleOverrides: {
                root: { borderRadius: 10 },
                sizeSmall: { height: 24 },
            },
        },
        MuiTabs: {
            styleOverrides: { root: { minHeight: 36 } },
        },
        MuiTab: {
            styleOverrides: {
                root: { minHeight: 36, paddingTop: 6, paddingBottom: 6, textTransform: 'none' },
            },
        },

        MuiButton: { styleOverrides: { root: { borderRadius: 5, textTransform: 'none' } } },
        MuiDivider: { styleOverrides: { root: { opacity: 1 } } },
        MuiListItemButton: {
            styleOverrides: {
                root: ({ theme }) => ({
                    borderRadius: 5,
                    '&.Mui-selected': {
                        backgroundColor: theme.palette.primary.main,
                        color: theme.palette.primary.contrastText,
                        // icons inside selected item
                        '& .MuiListItemIcon-root, & .MuiSvgIcon-root': {
                            color: theme.palette.primary.contrastText,
                        },
                        '&:hover': {
                            backgroundColor: darken(theme.palette.primary.main, 0.06),
                        },
                    },
                }),
            },
        },
    },
}, ruRU, ruRUPickers);

export default theme;
