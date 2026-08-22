interface Props {
  onSignOut?: () => void;
}

export default function AppHeader({ onSignOut }: Props) {
  return (
    <header className="app-header">
      <a className="brand" href={onSignOut ? "/" : undefined} aria-label="Pursue Store home">
        <span className="brand-mark">P</span>
        <span className="brand-name">Pursue Store</span>
      </a>
      <div className="header-context">
        <span className="header-caption">Certificate workspace</span>
        {onSignOut && (
          <button className="sign-out-button" onClick={onSignOut}>
            Sign out
          </button>
        )}
      </div>
    </header>
  );
}
