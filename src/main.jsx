import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import PwaUpdatePrompt from './components/PwaUpdatePrompt.jsx'
import AppDialog from './components/ui/AppDialog.jsx'
import Notice from './components/ui/Notice.jsx'

// The old activity recorder left data here that nothing reads any more.
try {
  for (const key of ['enabled', 'pending', 'pendingFlags']) {
    localStorage.removeItem(`activityRecording:${key}`)
  }
} catch {
  // Storage is blocked, so there is nothing to clear.
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
      <Notice />
      <AppDialog />
    </ErrorBoundary>
    {/* Sibling of ErrorBoundary: if a bad deploy crashes App into the
        fallback, the update banner still shows so the user can Refresh
        into a fixed build. */}
    <PwaUpdatePrompt />
  </StrictMode>,
)
