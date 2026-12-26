import type { Journal, QueueEntry } from './dispatchQueue';

function openJournal() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('nomi-pass', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('commands');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

// Each transaction reads and edits the current short FIFO before it commits.
// The pairing is the non-secret session ID, never the full refresh token.
function journal(db: IDBDatabase, pairing: string): Journal {
  function transact(change?: (records: QueueEntry[]) => QueueEntry[]) {
    return new Promise<QueueEntry[]>((resolve, reject) => {
      const tx = db.transaction('commands', change ? 'readwrite' : 'readonly', {
        durability: 'strict',
      });
      const store = tx.objectStore('commands');
      const get = store.get(pairing);
      let rows: QueueEntry[] = [];
      get.onsuccess = () => {
        rows = get.result ?? [];
        if (change) {
          rows = change(rows);
          if (rows.length) {
            store.put(rows, pairing);
          } else {
            store.delete(pairing);
          }
        }
      };
      tx.onabort = () => reject(tx.error ?? new Error('Dispatch storage failed'));
      tx.oncomplete = () => resolve(rows);
    });
  }
  return {
    read: () => transact(),
    put: async (entry) => {
      await transact((rows) => {
        const index = rows.findIndex((row) => row.command.requestId === entry.command.requestId);
        if (index < 0) {
          rows.push(entry);
        } else {
          rows[index] = entry;
        }
        return rows;
      });
    },
    remove: async (id) => {
      await transact((rows) => rows.filter((row) => row.command.requestId !== id));
    },
  };
}

// Hold one lock across the whole Pass session, including serial port teardown.
export async function withPassJournal(pairing: string, run: (journal: Journal) => Promise<void>) {
  if (!/^[a-f0-9-]{36}$/i.test(pairing) || !navigator.locks) {
    throw new Error('Pass needs a paired display with Web Locks');
  }
  return navigator.locks.request('nomi-pass-controller', { ifAvailable: true }, async (lock) => {
    if (!lock) {
      return false;
    }
    const db = await openJournal();
    try {
      await run(journal(db, pairing));
      return true;
    } finally {
      db.close();
    }
  });
}
