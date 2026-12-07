import type {} from '@mui/material/themeCssVarsAugmentation';
import { createTheme, alpha } from '@mui/material/styles';

/*
 * Segirt theme. Design source: "Emirhan Admin UI Design Skill.md" (soft, borderless
 * surfaces, strong typography, restrained colour) applied through MUI.
 * Ink is the primary action colour; the Segirt brand accent marks progress,
 * the active route and focus only. Every palette, shape, focus and state rule lives here.
 */

declare module '@mui/material/styles' {
  interface TypeBackground {
    frame: string;
    muted: string;
  }
  interface Palette {
    line: { main: string; strong: string };
    brand: Palette['primary'];
    status: Record<StatusTone, { fg: string; bg: string }>;
  }
  interface PaletteOptions {
    line?: { main: string; strong: string };
    brand?: PaletteOptions['primary'];
    status?: Record<StatusTone, { fg: string; bg: string }>;
  }
}

declare module '@mui/material/LinearProgress' {
  interface LinearProgressPropsColorOverrides {
    brand: true;
  }
}

export type StatusTone = 'neutral' | 'info' | 'pending' | 'success' | 'danger';

export const shadow = {
  card: '0 1px 2px rgb(16 24 40 / .04), 0 1px 3px rgb(16 24 40 / .06)',
  raised: '0 1px 2px rgb(16 24 40 / .06), 0 2px 6px rgb(16 24 40 / .06)',
  menu: '0 8px 24px -6px rgb(16 24 40 / .14), 0 2px 6px rgb(16 24 40 / .06)',
  dialog: '0 24px 48px -12px rgb(16 24 40 / .22)'
};

export const BRAND_LIGHT = '#C2410C';
const BRAND_DARK = '#F97316';

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: '#18181B', contrastText: '#FFFFFF' },
        brand: { main: BRAND_LIGHT, light: '#FFEDD5', dark: '#9A3412', contrastText: '#FFFFFF' },
        background: { default: '#F4F4F5', paper: '#FFFFFF', frame: '#FAFAFA', muted: '#F7F7F8' },
        text: { primary: '#18181B', secondary: '#5F5F69' },
        divider: '#E4E4E7',
        line: { main: '#E4E4E7', strong: '#D4D4D8' },
        success: { main: '#15803D' },
        warning: { main: '#B45309' },
        error: { main: '#BE123C' },
        info: { main: '#0369A1' },
        status: {
          neutral: { fg: '#52525B', bg: '#F4F4F5' },
          info: { fg: '#0369A1', bg: '#F0F9FF' },
          pending: { fg: '#B45309', bg: '#FFFBEB' },
          success: { fg: '#15803D', bg: '#F0FDF4' },
          danger: { fg: '#BE123C', bg: '#FFF1F2' }
        }
      }
    },
    dark: {
      palette: {
        primary: { main: '#FAFAFA', contrastText: '#18181B' },
        brand: { main: BRAND_DARK, light: '#431407', dark: '#FDBA74', contrastText: '#0C0C0E' },
        background: { default: '#121215', paper: '#18181C', frame: '#0C0C0E', muted: '#1F1F24' },
        text: { primary: '#FAFAFA', secondary: '#A1A1AA' },
        divider: '#2A2A30',
        line: { main: '#2A2A30', strong: '#3A3A42' },
        success: { main: '#86EFAC' },
        warning: { main: '#FCD34D' },
        error: { main: '#FDA4AF' },
        info: { main: '#7DD3FC' },
        status: {
          neutral: { fg: '#D4D4D8', bg: '#27272A' },
          info: { fg: '#7DD3FC', bg: 'rgb(12 74 110 / .4)' },
          pending: { fg: '#FCD34D', bg: 'rgb(120 53 15 / .4)' },
          success: { fg: '#86EFAC', bg: 'rgb(20 83 45 / .4)' },
          danger: { fg: '#FDA4AF', bg: 'rgb(136 19 55 / .4)' }
        }
      }
    }
  },
  shape: { borderRadius: 10 },
  spacing: 4,
  typography: {
    fontFamily: '"Inter Variable", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    h4: { fontSize: '1.625rem', fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.15 },
    h5: { fontSize: '1.375rem', fontWeight: 800, letterSpacing: '-0.015em', lineHeight: 1.2 },
    h6: { fontSize: '1rem', fontWeight: 650, letterSpacing: '-0.005em', lineHeight: 1.4 },
    subtitle1: { fontSize: '0.9375rem', fontWeight: 600, lineHeight: 1.4 },
    subtitle2: { fontSize: '0.875rem', fontWeight: 600, lineHeight: 1.4 },
    body1: { fontSize: '0.875rem', lineHeight: 1.5 },
    body2: { fontSize: '0.8125rem', lineHeight: 1.45 },
    caption: { fontSize: '0.75rem', fontWeight: 500, letterSpacing: '0.01em', lineHeight: 1.35 },
    button: { textTransform: 'none', fontWeight: 650, letterSpacing: 0 },
    overline: { textTransform: 'none', fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.01em' }
  },
  transitions: {
    easing: {
      easeInOut: 'cubic-bezier(0.2, 0, 0, 1)',
      easeOut: 'cubic-bezier(0, 0, 0, 1)',
      easeIn: 'cubic-bezier(0.3, 0, 1, 1)',
      sharp: 'cubic-bezier(0.2, 0, 0, 1)'
    },
    duration: {
      shortest: 120,
      shorter: 160,
      short: 200,
      standard: 250,
      complex: 300,
      enteringScreen: 250,
      leavingScreen: 200
    }
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: (t) => ({
        'html, body, #root': { height: '100%' },
        body: {
          backgroundColor: t.vars.palette.background.frame,
          overflow: 'hidden',
          WebkitFontSmoothing: 'antialiased',
          userSelect: 'none'
        },
        'input, textarea, [contenteditable="true"], .selectable': { userSelect: 'text' },
        '.tabular-nums, table': { fontVariantNumeric: 'tabular-nums' },
        '::selection': { backgroundColor: alpha(BRAND_LIGHT, 0.25) },
        '*::-webkit-scrollbar': { width: 10, height: 10 },
        '*::-webkit-scrollbar-thumb': {
          backgroundColor: t.vars.palette.line.strong,
          borderRadius: 8,
          border: '2px solid transparent',
          backgroundClip: 'content-box'
        },
        '*::-webkit-scrollbar-track': { background: 'transparent' },
        ':focus-visible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: 2 },
        // Settings > Appearance > Animations sets data-motion on <html>; with no setting yet follow the OS.
        '@media (prefers-reduced-motion: reduce)': {
          'html:not([data-motion]) *, html:not([data-motion]) *::before, html:not([data-motion]) *::after': {
            transitionDuration: '0.01ms !important',
            animationDuration: '0.01ms !important'
          }
        },
        'html[data-motion="off"] *, html[data-motion="off"] *::before, html[data-motion="off"] *::after': {
          transitionDuration: '0.01ms !important',
          animationDuration: '0.01ms !important'
        },
        '#root': { position: 'relative', zIndex: 1 },
        '#segirt-wallpaper': {
          position: 'fixed',
          inset: 0,
          zIndex: 0,
          pointerEvents: 'none',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          transform: 'scale(1.04)'
        },
        // Settings > Appearance > Rounded corners off: square the controls and surfaces.
        'html[data-rounded="false"]': {
          '& .MuiButton-root, & .MuiIconButton-root, & .MuiOutlinedInput-root, & .MuiListItemButton-root, & .MuiToggleButton-root, & .MuiAlert-root, & .MuiSnackbarContent-root': { borderRadius: 4 },
          '& .MuiMenuItem-root, & .MuiTooltip-tooltip': { borderRadius: 3 },
          '& .MuiCard-root, & .MuiDialog-paper, & .MuiPopover-paper, & .MuiMenu-paper': { borderRadius: 6 }
        }
      })
    },
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 10,
          minHeight: 36,
          paddingInline: 14,
          whiteSpace: 'nowrap',
          '&.Mui-focusVisible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: 2 },
          variants: [
            { props: { size: 'small' }, style: { minHeight: 32, paddingInline: 10, fontSize: 13 } },
            { props: { size: 'large' }, style: { minHeight: 40, paddingInline: 18 } },
            {
              props: { variant: 'outlined' },
              style: {
                borderColor: t.vars.palette.line.main,
                color: t.vars.palette.text.primary,
                backgroundColor: t.vars.palette.background.paper,
                '&:hover': {
                  borderColor: t.vars.palette.line.strong,
                  backgroundColor: t.vars.palette.background.muted
                }
              }
            },
            {
              props: { variant: 'text', color: 'primary' },
              style: {
                color: t.vars.palette.text.primary,
                '&:hover': { backgroundColor: `rgba(${t.vars.palette.primary.mainChannel} / 0.05)` }
              }
            }
          ]
        })
      }
    },
    MuiIconButton: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 10,
          color: t.vars.palette.text.secondary,
          '&:hover': {
            color: t.vars.palette.text.primary,
            backgroundColor: `rgba(${t.vars.palette.primary.mainChannel} / 0.06)`
          },
          '&.Mui-focusVisible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: 1 }
        })
      }
    },
    MuiPaper: { defaultProps: { elevation: 0 }, styleOverrides: { root: { backgroundImage: 'none' } } },
    MuiCard: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 16,
          boxShadow: shadow.card,
          ...t.applyStyles('dark', { boxShadow: 'none', border: `1px solid ${t.vars.palette.line.main}` })
        })
      }
    },
    MuiTextField: { defaultProps: { size: 'small' } },
    MuiFormControl: { defaultProps: { size: 'small' } },
    MuiSelect: { defaultProps: { size: 'small' } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 10,
          backgroundColor: t.vars.palette.background.paper,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: t.vars.palette.line.main },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: t.vars.palette.line.strong },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': {
            borderColor: t.vars.palette.brand.main,
            borderWidth: 1.5
          }
        }),
        input: { fontSize: 14 }
      }
    },
    MuiInputLabel: { defaultProps: { shrink: true } },
    MuiFormLabel: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          fontSize: 13,
          fontWeight: 600,
          color: t.vars.palette.text.primary,
          '&.Mui-focused': { color: t.vars.palette.text.primary }
        })
      }
    },
    MuiFormHelperText: {
      styleOverrides: { root: ({ theme: t }) => ({ marginInline: 0, fontSize: 12.5, color: t.vars.palette.text.secondary }) }
    },
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme: t }) => ({ borderColor: t.vars.palette.line.main, fontSize: 13.5, paddingBlock: 10 }),
        head: ({ theme: t }) => ({
          fontSize: 12,
          fontWeight: 600,
          color: t.vars.palette.text.secondary,
          backgroundColor: t.vars.palette.background.muted,
          paddingBlock: 8,
          whiteSpace: 'nowrap'
        })
      }
    },
    MuiTableRow: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          '&.MuiTableRow-hover:hover': { backgroundColor: `rgba(${t.vars.palette.primary.mainChannel} / 0.035)` },
          '&.Mui-selected, &.Mui-selected:hover': {
            backgroundColor: `color-mix(in srgb, ${t.vars.palette.brand.main} 11%, transparent)`
          },
          '&:focus-visible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: -2 }
        })
      }
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          height: 6,
          borderRadius: 999,
          backgroundColor: t.vars.palette.background.muted,
          ...t.applyStyles('dark', { backgroundColor: t.vars.palette.line.main })
        }),
        bar: { borderRadius: 999 }
      }
    },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 40 },
        indicator: ({ theme: t }) => ({ height: 2, borderRadius: 2, backgroundColor: t.vars.palette.primary.main })
      }
    },
    MuiTab: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          textTransform: 'none',
          fontWeight: 500,
          fontSize: 14,
          minHeight: 40,
          minWidth: 0,
          paddingInline: 2,
          marginRight: 20,
          color: t.vars.palette.text.secondary,
          '&.Mui-selected': { color: t.vars.palette.text.primary, fontWeight: 650 }
        })
      }
    },
    MuiChip: { styleOverrides: { root: { borderRadius: 999, fontWeight: 500 }, sizeSmall: { height: 24 } } },
    MuiTooltip: {
      defaultProps: { arrow: true, enterDelay: 400 },
      styleOverrides: {
        tooltip: ({ theme: t }) => ({
          backgroundColor: t.vars.palette.primary.main,
          color: t.vars.palette.primary.contrastText,
          fontSize: 12,
          borderRadius: 8,
          padding: '6px 8px'
        }),
        arrow: ({ theme: t }) => ({ color: t.vars.palette.primary.main })
      }
    },
    MuiPopover: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ borderRadius: 12, border: `1px solid ${t.vars.palette.line.main}`, boxShadow: shadow.menu })
      }
    },
    MuiMenu: {
      styleOverrides: {
        paper: ({ theme: t }) => ({ borderRadius: 12, border: `1px solid ${t.vars.palette.line.main}`, boxShadow: shadow.menu }),
        list: { padding: 4 }
      }
    },
    MuiMenuItem: {
      styleOverrides: {
        root: { borderRadius: 8, minHeight: 34, fontSize: 13.5, gap: 10, '& svg': { flexShrink: 0 } }
      }
    },
    MuiListItemIcon: { styleOverrides: { root: { minWidth: 0 } } },
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme: t }) => ({
          borderRadius: 16,
          boxShadow: shadow.dialog,
          ...t.applyStyles('dark', { border: `1px solid ${t.vars.palette.line.strong}` })
        })
      }
    },
    MuiDialogTitle: { styleOverrides: { root: { fontSize: 18, fontWeight: 750, letterSpacing: '-0.01em', paddingBottom: 4 } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '12px 24px 20px', gap: 8 } } },
    MuiBackdrop: {
      styleOverrides: {
        root: { variants: [{ props: { invisible: false }, style: { backgroundColor: 'rgb(9 9 11 / .4)' } }] }
      }
    },
    MuiSnackbarContent: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 12,
          backgroundColor: t.vars.palette.primary.main,
          color: t.vars.palette.primary.contrastText,
          fontSize: 13.5
        })
      }
    },
    MuiAlert: { styleOverrides: { root: { borderRadius: 12, fontSize: 13.5, alignItems: 'center' } } },
    MuiListItemButton: {
      styleOverrides: {
        root: ({ theme: t }) => ({
          borderRadius: 10,
          '&.Mui-focusVisible': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: -2 }
        })
      }
    },
    MuiSwitch: {
      styleOverrides: {
        root: { width: 42, height: 24, padding: 0, margin: '0 4px' },
        switchBase: ({ theme: t }) => ({
          padding: 3,
          '&.Mui-checked': {
            transform: 'translateX(18px)',
            color: '#fff',
            '& + .MuiSwitch-track': { backgroundColor: t.vars.palette.brand.main, opacity: 1 }
          },
          '&.Mui-focusVisible + .MuiSwitch-track': { outline: `2px solid ${t.vars.palette.brand.main}`, outlineOffset: 2 }
        }),
        thumb: { width: 18, height: 18, boxShadow: 'none' },
        track: ({ theme: t }) => ({ borderRadius: 999, backgroundColor: t.vars.palette.line.strong, opacity: 1 })
      }
    },
    MuiDrawer: { styleOverrides: { paper: { backgroundImage: 'none' } } },
    MuiLink: { defaultProps: { underline: 'hover' } }
  }
});
