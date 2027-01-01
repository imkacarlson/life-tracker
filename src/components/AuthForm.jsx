import { useState } from 'react'

function AuthForm({ onSignIn, message }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (signingIn) return
    setSigningIn(true)
    await onSignIn(email, password)
    setSigningIn(false)
  }

  return (
    <div className="app-page">
      <h1>Life Tracker</h1>
      <div className="card">
        <h2>Sign in</h2>
        <form onSubmit={handleSubmit} className="form">
          <label className="label">
            Email
            <input
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
            />
          </label>
          <label className="label">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <div className="actions">
            <button type="submit" disabled={signingIn}>
              {signingIn ? 'Signing in\u2026' : 'Sign in'}
            </button>
          </div>
        </form>
        {message && (
          <p className="message" role="alert">
            {message}
          </p>
        )}
      </div>
    </div>
  )
}

export default AuthForm
