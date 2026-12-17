import { createRoot } from 'react-dom/client'
import 'tailwindcss/tailwind.css'
import 'assets/design-tokens.css'
import 'assets/octo-dropdown.css'
import 'assets/buttons.css'
import 'assets/dark-theme.css'
import App from 'components/App'
import SetupGate from 'pages/setup/SetupGate'
import { BrowserRouter as Router } from 'react-router-dom'
import { ConfigProvider, theme as antdTheme, type ThemeConfig } from 'antd'
import { ThemeProvider, useTheme, type ResolvedTheme } from 'contexts/ThemeContext'
import { UnsavedChangesProvider } from 'contexts/UnsavedChangesContext'

const GEIST_FONT_STACK =
  "'Geist', -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"

function buildSquidTheme(resolved: ResolvedTheme): ThemeConfig {
  const isDark = resolved === 'dark'

  return {
    algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: isDark ? '#3898ff' : '#0071e3',
      colorInfo: isDark ? '#3898ff' : '#0071e3',
      colorSuccess: isDark ? '#16a360' : '#058a54',
      colorWarning: isDark ? '#f59e0b' : '#d97706',
      colorError: isDark ? '#ef4444' : '#d92d20',
      colorLink: isDark ? '#59aef7' : '#0066cc',
      colorLinkHover: isDark ? '#82c4fc' : '#0055b3',
      colorTextBase: isDark ? '#edf2f7' : '#18181b',
      colorBgContainer: isDark ? '#141e29' : '#ffffff',
      colorBgElevated: isDark ? '#1b2736' : '#ffffff',
      colorBorder: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(24, 24, 27, 0.15)',
      colorBorderSecondary: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(24, 24, 27, 0.075)',
      borderRadius: 9,
      borderRadiusSM: 8,
      borderRadiusLG: 14,
      controlHeight: 36,
      fontFamily: GEIST_FONT_STACK,
      fontSize: 14,
    },
    components: {
      Button: {
        colorPrimary: isDark ? '#00874d' : '#058a54',
        colorPrimaryHover: isDark ? '#009c59' : '#047144',
        colorPrimaryActive: isDark ? '#007040' : '#035c37',
        defaultColor: isDark ? '#d5e0ec' : '#3f3f46',
        defaultBorderColor: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(24, 24, 27, 0.16)',
        defaultHoverColor: isDark ? '#6ab9fb' : '#0066cc',
        defaultHoverBorderColor: isDark ? 'rgba(89, 174, 247, 0.5)' : 'rgba(0, 113, 227, 0.45)',
        defaultHoverBg: isDark ? 'rgba(56, 152, 255, 0.12)' : 'rgba(0, 113, 227, 0.045)',
        borderRadius: 9,
        controlHeight: 36,
        controlHeightSM: 30,
        fontWeight: 500,
        primaryShadow: isDark ? 'none' : '0 1px 2px rgba(5, 138, 84, 0.22)',
        defaultShadow: isDark ? 'none' : '0 1px 2px rgba(24, 24, 27, 0.03)',
        dangerShadow: isDark ? 'none' : '0 1px 2px rgba(217, 45, 32, 0.2)',
      },
      Input: {
        borderRadius: 9,
        controlHeight: 36,
        paddingInline: 12,
        activeShadow: isDark ? '0 0 0 3px rgba(56, 152, 255, 0.22)' : '0 0 0 3px rgba(0, 113, 227, 0.14)',
        hoverBorderColor: isDark ? 'rgba(148, 163, 184, 0.36)' : 'rgba(15, 23, 42, 0.28)',
        activeBorderColor: isDark ? '#3898ff' : '#0071e3',
      },
      InputNumber: {
        borderRadius: 9,
        controlHeight: 36,
        activeShadow: isDark ? '0 0 0 3px rgba(56, 152, 255, 0.22)' : '0 0 0 3px rgba(0, 113, 227, 0.14)',
        hoverBorderColor: isDark ? 'rgba(148, 163, 184, 0.36)' : 'rgba(15, 23, 42, 0.28)',
        activeBorderColor: isDark ? '#3898ff' : '#0071e3',
      },
      Select: {
        borderRadius: 9,
        controlHeight: 36,
        optionSelectedBg: isDark ? 'rgba(56, 152, 255, 0.18)' : 'rgba(0, 113, 227, 0.09)',
        optionActiveBg: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.04)',
      },
      Tabs: {
        inkBarColor: isDark ? '#3898ff' : '#0071e3',
        itemActiveColor: isDark ? '#6ab9fb' : '#0071e3',
        itemSelectedColor: isDark ? '#6ab9fb' : '#0071e3',
        itemHoverColor: isDark ? '#edf2f7' : '#111827',
        itemColor: isDark ? '#8ea1b8' : '#6b7280',
        horizontalItemPadding: '10px 4px',
      },
      Table: {
        headerBg: isDark ? '#182432' : '#f8f9fb',
        headerColor: isDark ? '#8ea1b8' : '#6b7280',
        borderColor: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.07)',
        rowHoverBg: isDark ? 'rgba(148, 163, 184, 0.07)' : 'rgba(15, 23, 42, 0.025)',
        headerSplitColor: 'transparent',
      },
      Switch: {
        colorPrimary: isDark ? '#3898ff' : '#0071e3',
        colorPrimaryHover: isDark ? '#59aef7' : '#0062c4',
      },
      Modal: {
        contentBg: isDark ? '#172230' : '#ffffff',
        headerBg: isDark ? '#172230' : '#ffffff',
      },
      Popover: {
        colorBgElevated: isDark ? '#1b2736' : '#ffffff',
      },
    },
  }
}

function ThemedRoot() {
  const { resolvedTheme } = useTheme()

  return (
    <ConfigProvider theme={buildSquidTheme(resolvedTheme)}>
      <UnsavedChangesProvider>
        <SetupGate>
          <App />
        </SetupGate>
      </UnsavedChangesProvider>
    </ConfigProvider>
  )
}

const container = document.getElementById('root') as HTMLDivElement
const root = createRoot(container)

root.render(
  <Router>
    <ThemeProvider>
      <ThemedRoot />
    </ThemeProvider>
  </Router>,
)
