import { useEffect, useState } from "react";
import DomainDashboard from "./DomainDashboard";
import DomainDetail from "./DomainDetail";
import Login from "./Login";
import AppHeader from "./components/AppHeader";
import { hasAuthToken, setAuthToken } from "./api";

function detailMatch() {
  return window.location.pathname.match(/^\/(.+)\/manage\/?$/);
}

export default function App() {
  const [authenticated, setAuthenticated] = useState(hasAuthToken());
  const [detailPath, setDetailPath] = useState(detailMatch());

  useEffect(() => {
    const expire = () => setAuthenticated(false);
    window.addEventListener("auth-expired", expire);
    return () => window.removeEventListener("auth-expired", expire);
  }, []);

  if (!authenticated)
    return (
      <Login
        onSuccess={() => {
          setAuthenticated(true);
          setDetailPath(detailMatch());
        }}
      />
    );

  function signOut() {
    setAuthToken(null);
    setAuthenticated(false);
  }

  const match = detailPath;
  return (
    <>
      <AppHeader onSignOut={signOut} />
      {match ? <DomainDetail domainId={decodeURIComponent(match[1])} /> : <DomainDashboard />}
    </>
  );
}
