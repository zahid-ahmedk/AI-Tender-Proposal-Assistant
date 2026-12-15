import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import './index.css';
import { LoginScreen } from './components/LoginScreen.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { API_ENABLED, describeApiError } from './api/client.ts';
import { restoreSession, signIn, signOut } from './api/auth.ts';
import { onUnauthorized } from './api/session.ts';
import type { AuthUser } from './api/team.ts';

// The workspace code loads separately so the login screen appears without waiting for it.
const loadApp = () => import('./App.tsx');
const App = lazy(loadApp);

function RootGate() {
  // Demo mode (no VITE_API_URL): the login screen is a preview and anything signs in.
  const [demoAuthenticated, setDemoAuthenticated] = useState(false);
  // Server mode: a real login. `checking` covers the moment we look for a session left over from a page refresh.
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(API_ENABLED);
  const [notice, setNotice] = useState('');

  // Fetch the workspace in the background while the person is still signing in.
  useEffect(() => {
    loadApp().catch(() => {
      // Surfaces through the error boundary when the workspace is actually needed.
    });
  }, []);

  useEffect(() => {
    if (!API_ENABLED) return;
    let cancelled = false;
    restoreSession()
      .then((restored) => {
        if (!cancelled) setUser(restored);
      })
      .catch((error) => {
        if (!cancelled) setNotice(describeApiError(error));
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    // The server rejected our token mid-session (expired, or the account was switched off).
    const stopListening = onUnauthorized(() => {
      setUser(null);
      setNotice('Your session has ended. Please sign in again.');
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, []);

  const signedIn = API_ENABLED ? user !== null : demoAuthenticated;

  if (checking) {
    return (
      <div role="status" className="h-screen w-full bg-[#F8FAFC] flex items-center justify-center text-[13px] text-[#64748B]">
        Checking your session…
      </div>
    );
  }

  if (!signedIn) {
    return (
      <LoginScreen
        onAuthenticated={() => setDemoAuthenticated(true)}
        notice={notice}
        onSignIn={
          API_ENABLED
            ? async (email, password) => {
                try {
                  const signedInUser = await signIn(email, password);
                  setNotice('');
                  setUser(signedInUser);
                } catch (error) {
                  throw new Error(describeApiError(error));
                }
              }
            : undefined
        }
      />
    );
  }

  return (
    // Inside RootGate on purpose: when the workspace crashes, retrying must not sign the person out.
    <ErrorBoundary variant="page">
      <Suspense
        fallback={
          <div role="status" className="h-screen w-full bg-[#F8FAFC]">
            <span className="sr-only">Loading TenderIQ…</span>
          </div>
        }
      >
        <App
          currentUser={user ?? undefined}
          onSignOut={() => {
            if (API_ENABLED) {
              signOut();
              setUser(null);
              setNotice('');
            } else {
              setDemoAuthenticated(false);
            }
          }}
        />
      </Suspense>
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Last resort, e.g. the login screen itself crashing. */}
    <ErrorBoundary variant="page">
      <RootGate />
    </ErrorBoundary>
  </StrictMode>
);
