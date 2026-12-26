import { Settings, useManagedScreen } from '../foh/displaySettings';
import { FrontOfHouse } from '../foh/FrontOfHouse';
import { displays, getDisplay, Launcher } from '../foh/Launcher';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LoginScreen } from '../screens/LoginScreen';
import { KitchenDisplayScreen } from '../screens/KitchenDisplayScreen';
import { useKitchenDisplayPolling } from '../hooks/useKitchenDisplayPolling';

const PassDemo = lazy(() => import('../pass/Demo'));
const Demo = lazy(() => import('../foh/Demo'));

export function App() {
  if (/^\/pass\/demo\/?$/.test(window.location.pathname)) {
    return (
      <Suspense fallback={null}>
        <PassDemo />
      </Suspense>
    );
  }
  if (/^\/foh\/demo(?:\/|$)/.test(window.location.pathname)) {
    return (
      <Suspense fallback={null}>
        <Demo />
      </Suspense>
    );
  }
  return <LiveApp />;
}

function LiveApp() {
  const { session, signIn, signOut, status, updateSession } = useAuth();
  const [signInError, setSignInError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const { view, settings, setUpdate } = useManagedScreen(
    session,
    getDisplay(window.location.pathname) ?? 'kitchen'
  );
  const display = view === 'kitchen' ? null : view;
  useEffect(() => {
    if (display) {
      document.title = (display === 'launcher' ? 'Front of house' : displays[display]) + ' · Nomi';
    }
  }, [display]);
  const { data, error, isLoading, lastSuccessfulFetchAt } = useKitchenDisplayPolling(
    display === 'launcher' ? null : session,
    {
      frontOfHouse: Boolean(display),
      settings,
      onAuthFailure: signOut,
      onSessionRefresh: updateSession,
    }
  );

  useEffect(() => setUpdate(lastSuccessfulFetchAt), [setUpdate, lastSuccessfulFetchAt]);
  if (status !== 'authenticated' || session == null) {
    return (
      <LoginScreen
        title={display ? 'Front of house' : 'Kitchen Display'}
        isLoading={isSigningIn}
        error={signInError}
        onSubmit={async (params) => {
          setIsSigningIn(true);
          try {
            await signIn(params);
            setSignInError(null);
          } catch (caught) {
            setSignInError(caught instanceof Error ? caught.message : 'Sign in failed');
          } finally {
            setIsSigningIn(false);
          }
        }}
      />
    );
  }

  if (display === 'launcher') {
    return <Launcher />;
  }
  if (display) {
    return (
      <Settings.Provider value={settings}>
        <FrontOfHouse
          display={display}
          data={data}
          error={error}
          lastSuccessfulFetchAt={lastSuccessfulFetchAt}
        />
      </Settings.Provider>
    );
  }

  return (
    <Settings.Provider value={settings}>
      <KitchenDisplayScreen
        data={data}
        error={error}
        isLoading={isLoading}
        lastSuccessfulFetchAt={lastSuccessfulFetchAt}
      />
    </Settings.Provider>
  );
}
