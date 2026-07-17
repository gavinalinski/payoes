export type SpendingNote = {
  secret: string;
  commitment: string;
  nullifier: string;
  amount: string;
  assetId: number;
  paymentIdHash: string;
  leafIndex: number;
  merkleRoot: string;
  recipientHash: string;
  pathElements: string[];
  pathIndices: number[];
};

const DB_NAME = "payoes-shielded";
const DB_VERSION = 1;
const STORE_NAME = "notes";
const ENCRYPTION_KEY_STORAGE = "payoes:shielded-note-key";

type StoredNoteRecord = {
  paymentId: string;
  iv: string;
  ciphertext: string;
};

function isBrowser() {
  return typeof window !== "undefined";
}

function toBase64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function getOrCreateEncryptionKey() {
  const existing = localStorage.getItem(ENCRYPTION_KEY_STORAGE);
  if (existing) {
    return crypto.subtle.importKey(
      "raw",
      fromBase64(existing),
      "AES-GCM",
      false,
      ["encrypt", "decrypt"],
    );
  }

  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"],
  );
  const exported = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  localStorage.setItem(ENCRYPTION_KEY_STORAGE, toBase64(exported));
  return key;
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "paymentId" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Unable to open note store"));
  });
}

async function readRecord(paymentId: string) {
  const database = await openDatabase();

  return new Promise<StoredNoteRecord | null>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(paymentId);

    request.onsuccess = () => {
      resolve((request.result as StoredNoteRecord | undefined) ?? null);
    };
    request.onerror = () => {
      reject(request.error ?? new Error("Unable to read spending note"));
    };
  });
}

async function writeRecord(record: StoredNoteRecord) {
  const database = await openDatabase();

  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(record);

    request.onsuccess = () => resolve();
    request.onerror = () => {
      reject(request.error ?? new Error("Unable to save spending note"));
    };
  });
}

async function deleteRecord(paymentId: string) {
  const database = await openDatabase();

  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(paymentId);

    request.onsuccess = () => resolve();
    request.onerror = () => {
      reject(request.error ?? new Error("Unable to delete spending note"));
    };
  });
}

async function encryptNote(note: SpendingNote) {
  const key = await getOrCreateEncryptionKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(note));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded,
  );

  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

async function decryptNote(record: StoredNoteRecord) {
  const key = await getOrCreateEncryptionKey();
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(record.iv) },
    key,
    fromBase64(record.ciphertext),
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as SpendingNote;
}

export async function saveSpendingNote(
  paymentPublicId: string,
  note: SpendingNote,
) {
  if (!isBrowser()) {
    return;
  }

  const encrypted = await encryptNote(note);
  await writeRecord({
    paymentId: paymentPublicId,
    iv: encrypted.iv,
    ciphertext: encrypted.ciphertext,
  });
}

export async function loadSpendingNote(
  paymentPublicId: string,
): Promise<SpendingNote | null> {
  if (!isBrowser()) {
    return null;
  }

  const record = await readRecord(paymentPublicId);
  if (!record) {
    return null;
  }

  try {
    return await decryptNote(record);
  } catch {
    return null;
  }
}

export async function clearSpendingNote(paymentPublicId: string) {
  if (!isBrowser()) {
    return;
  }

  await deleteRecord(paymentPublicId);
}
