import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { randomUUID } from 'expo-crypto';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { LocalStore } from './data/localStore';
import { deleteAllPictures, pictureFiles } from './data/pictureFiles';
import { PracticeSession, type PracticeSnapshot } from './practice/practiceSession';
import { Debounced } from './sync/debounce';
import { SupabasePictureRemote } from './sync/pictureRemote';
import { PictureSync } from './sync/pictureSync';
import { supabase } from './sync/supabase';
import { SyncEngine } from './sync/syncEngine';

const SYNC_AFTER_REVIEW_MS = 4000;

interface KilmaContextValue {
  store: LocalStore;
  practice: PracticeSession;
  session: Session | null;
  authReady: boolean;
  /** Bumps whenever local data changes, so screens re-read the store. */
  dataVersion: number;
  dataChanged: () => void;
  requestSync: () => void;
  /** Syncs now and resolves once done; false if it couldn't reach the server. */
  syncNow: () => Promise<boolean>;
  /** Signs out and clears this phone's copy of the words. */
  signOut: () => Promise<void>;
}

const KilmaContext = createContext<KilmaContextValue | null>(null);

export function KilmaProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const store = useMemo(() => new LocalStore(db, randomUUID), [db]);
  const engine = useMemo(() => new SyncEngine(store, supabase), [store]);
  const pictures = useMemo(() => new PictureSync(store, pictureFiles, new SupabasePictureRemote(supabase)), [store]);
  const [dataVersion, setDataVersion] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Local data is ready once any one-off upgrade work is done; sync waits for it so they never write at once.
  const [localReady, setLocalReady] = useState(false);
  const dataChanged = useCallback(() => setDataVersion((v) => v + 1), []);

  // Words first and on their own, so a slow picture never holds up a review. Pictures follow once words are in,
  // and a picture failure only waits for the next sync: it doesn't mean the words didn't make it.
  const syncAll = useCallback(
    () => engine.sync()
      .then((pulled) => { if (pulled) dataChanged(); })
      .then(() => pictures.sync().catch((e: unknown) => { console.log('pictures skipped', e); return false; }))
      .then((arrived) => { if (arrived) dataChanged(); }),
    [engine, pictures, dataChanged],
  );

  // Silent by design: no "synced" indicator. A failure just waits for the next trigger.
  const requestSync = useCallback(() => {
    syncAll().catch((e: unknown) => {
      // Offline is the normal case (underground); retry happens on the next trigger, so don't raise a warning.
      if (__DEV__) console.log('sync skipped', e);
    });
  }, [syncAll]);

  const syncNow = useCallback(async () => {
    try {
      await syncAll();
      return true;
    } catch {
      return false;
    }
  }, [syncAll]);

  const signOut = useCallback(async () => {
    await store.wipe();
    deleteAllPictures();
    await supabase.auth.signOut({ scope: 'local' });
    dataChanged();
  }, [store, dataChanged]);

  const syncSoon = useMemo(() => new Debounced(requestSync, SYNC_AFTER_REVIEW_MS), [requestSync]);
  const practice = useMemo(() => new PracticeSession(store, () => syncSoon.schedule()), [store, syncSoon]);

  // One-off after an upgrade that cleared cached schedules, then the remembered practice direction.
  useEffect(() => {
    store.refreshStaleStates()
      .then(() => practice.loadMode())
      .catch((e: unknown) => console.warn('Couldn’t prepare local data', e))
      .finally(() => { setLocalReady(true); dataChanged(); });
  }, [store, practice, dataChanged]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session || !localReady) return;
    requestSync();
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') requestSync(); });
    let wasOnline = true;
    const net = NetInfo.addEventListener((s) => {
      const online = Boolean(s.isConnected && s.isInternetReachable !== false);
      if (online && !wasOnline) requestSync();
      wasOnline = online;
    });
    return () => { app.remove(); net(); };
  }, [session, localReady, requestSync]);

  const value = useMemo(
    () => ({ store, practice, session, authReady, dataVersion, dataChanged, requestSync, syncNow, signOut }),
    [store, practice, session, authReady, dataVersion, dataChanged, requestSync, syncNow, signOut],
  );
  return <KilmaContext.Provider value={value}>{children}</KilmaContext.Provider>;
}

export function useKilma(): KilmaContextValue {
  const ctx = useContext(KilmaContext);
  if (!ctx) throw new Error('useKilma must be used inside KilmaProvider');
  return ctx;
}

export function usePractice(): PracticeSnapshot & { session: PracticeSession } {
  const { practice } = useKilma();
  const snapshot = useSyncExternalStore(practice.subscribe, practice.getSnapshot);
  return { ...snapshot, session: practice };
}
