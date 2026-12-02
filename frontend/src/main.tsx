import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import '@fontsource-variable/plus-jakarta-sans/wght.css';
import './index.css';
import { LoginScreen } from './components/LoginScreen.tsx';

// The workspace code loads separately so the login screen appears without waiting for it.
const loadApp = () => import('./App.tsx');
const App = lazy(loadApp);

function RootGate() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Fetch the workspace in the background while the person is still signing in.
  useEffect(() => {
    void loadApp();
  }, []);

  if (!isAuthenticated) {
    return <LoginScreen onAuthenticated={() => setIsAuthenticated(true)} />;
  }

  return (
    <Suspense
      fallback={
        <div role="status" className="h-screen w-full bg-[#F8FAFC]">
          <span className="sr-only">Loading TenderIQ…</span>
        </div>
      }
    >
      <App onSignOut={() => setIsAuthenticated(false)} />
    </Suspense>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootGate />
  </StrictMode>
);
