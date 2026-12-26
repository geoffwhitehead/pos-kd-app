import { Settings, useManagedScreen } from '../foh/displaySettings';
import { FrontOfHouse } from '../foh/FrontOfHouse';
import { displays, getDisplay, Launcher } from '../foh/Launcher';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { LoginScreen } from '../screens/LoginScreen';
import { KitchenDisplayScreen } from '../screens/KitchenDisplayScreen';
import { useKitchenDisplayPolling } from '../hooks/useKitchenDisplayPolling';

const PassScreen = lazy(() =>
  import('../pass/PassScreen').then((module) => ({ default: module.PassScreen }))
);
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
  const { view, settings, setUpdate, passEnabled } = useManagedScreen(
    session,
    /^\/pass\/?$/.test(window.location.pathname)
      ? 'pass'
      : (getDisplay(window.location.pathname) ?? 'kitchen')
  );
  const display = view === 'kitchen' ? null : view;
  useEffect(() => {
    if (display === 'pass') {
      document.title = 'Pass · Nomi';
    } else if (display) {
      document.title = (display === 'launcher' ? 'Front of house' : displays[display]) + ' · Nomi';
    }
  }, [display]);
  const { data, error, isLoading, lastSuccessfulFetchAt } = useKitchenDisplayPolling(
    display === 'launcher' || (display === 'pass' && !passEnabled) ? null : session,
    {
      frontOfHouse: Boolean(display) && display !== 'pass',
      pass: display === 'pass',
      settings,
      onAuthFailure: signOut,
      onSessionRefresh: updateSession,
    }
  );

  useEffect(() => setUpdate(lastSuccessfulFetchAt), [setUpdate, lastSuccessfulFetchAt]);
  if (status !== 'authenticated' || session == null) {
    return (
      <LoginScreen
        title={display === 'pass' ? 'Kitchen pass' : display ? 'Front of house' : 'Kitchen Display'}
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
    return <Launcher passEnabled={passEnabled} />;
  }
  if (display === 'pass') {
    if (!passEnabled) {
      return (
        <main style={{ padding: 32 }}>
          Pass requires an authorised display. <a href="/">Open kitchen</a>
        </main>
      );
    }
    return (
      <Settings.Provider value={settings}>
        <Suspense fallback={null}>
          <PassScreen
            key={session.refreshToken.split('.')[1]}
            session={session}
            data={data}
            error={error}
          />
        </Suspense>
      </Settings.Provider>
    );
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
