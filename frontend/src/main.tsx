import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';

function RootGate() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  if (!isAuthenticated) {
    return <LoginScreen onAuthenticated={() => setIsAuthenticated(true)} />;
  }

  return <App onSignOut={() => setIsAuthenticated(false)} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootGate />
  </StrictMode>
);
