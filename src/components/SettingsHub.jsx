function SettingsHub({
  onEditDailyTemplate,
  onBackToPages,
  loading,
  loadFailed,
  onRetry,
  sportsScoresEnabled = true,
  onToggleSportsScores,
}) {
  return (
    <section className="settings-hub">
      <div className="settings-header">
        <h2>Settings</h2>
        <button className="ghost" type="button" onClick={onBackToPages}>
          Done
        </button>
      </div>

      {loading ? (
        <div className="settings-loading">Loading settings…</div>
      ) : loadFailed ? (
        <div className="settings-loading" role="alert">
          <p>Couldn&rsquo;t load your settings. Check your connection. Nothing has been lost.</p>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <div className="settings-grid">
          <div className="settings-card">
            <div>
              <h3>Daily Template</h3>
              <p className="subtle">
                Your own text, added to the top of the ASAP list in every AI Daily.
              </p>
            </div>
            <button type="button" onClick={onEditDailyTemplate}>
              Edit
            </button>
          </div>

          <div className="settings-card">
            <div>
              <h3 id="sports-scores-label">Sports Score Alerts</h3>
              <p className="subtle">
                Emails you a score summary when one of your teams finishes a game. If the emails
                ever stop, turn this off and on again.
              </p>
            </div>
            {/* role="switch": a saved on/off setting, so screen readers say "on" or "off". */}
            <button
              type="button"
              role="switch"
              aria-checked={sportsScoresEnabled}
              aria-labelledby="sports-scores-label"
              className={`settings-toggle ${sportsScoresEnabled ? 'active' : ''}`}
              onClick={() => onToggleSportsScores?.(!sportsScoresEnabled)}
            >
              {sportsScoresEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

export default SettingsHub
