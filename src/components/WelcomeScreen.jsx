function WelcomeScreen({ session, onCreateNotebook, onSignOut }) {
  return (
    <div className="app-page">
      <h1>Life Tracker</h1>
      <div className="card">
        <h2>Create your first notebook</h2>
        <p className="subtle">A notebook holds sections, and each section holds your pages.</p>
        <button type="button" onClick={onCreateNotebook}>
          New notebook
        </button>
      </div>
      <p className="subtle">
        Signed in as {session.user.email}{' '}
        <button type="button" className="ghost" onClick={onSignOut}>
          Sign out
        </button>
      </p>
    </div>
  )
}

export default WelcomeScreen
