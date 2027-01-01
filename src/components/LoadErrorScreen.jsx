import { useEffect } from 'react'

const reload = () => window.location.reload()

/**
 * Shown when your notebooks couldn't be loaded at startup. Without it, a bad
 * connection would look like an account with nothing in it.
 */
function LoadErrorScreen() {
  // Try again by itself once the connection is back.
  useEffect(() => {
    window.addEventListener('online', reload)
    return () => window.removeEventListener('online', reload)
  }, [])

  return (
    <div className="app-page" role="alert">
      <h1>Life Tracker</h1>
      <div className="card">
        <h2>Couldn&rsquo;t load your notebooks</h2>
        <p className="subtle">Check your connection. Nothing has been lost.</p>
        <button type="button" onClick={reload}>
          Try again
        </button>
      </div>
    </div>
  )
}

export default LoadErrorScreen
