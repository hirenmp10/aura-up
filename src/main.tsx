import '@fontsource-variable/manrope'
import '@fontsource/barlow-condensed/600.css'
import '@fontsource/barlow-condensed/700.css'
import '@fontsource/barlow-condensed/700-italic.css'
import { MotionConfig } from 'framer-motion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { watchGlobalErrors } from './services/errorReport'
import { watchInstallPrompt } from './services/install'
import { openCloudOwner } from './services/cloudflareGateway'
import { followOtherTabs } from './services/owner'
import './index.css'

// On the friends-only site, open the signed-in account's own data before anything renders.
openCloudOwner()
followOtherTabs()
watchGlobalErrors()
watchInstallPrompt()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </ErrorBoundary>
    </MotionConfig>
  </StrictMode>,
)
