const DB_NAME = 'object-atlas';
const DB_VERSION = 1;
let connection;

const open = () => {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('当前浏览器不支持本地存储')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('recipes')) db.createObjectStore('recipes', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开本地存储'));
    request.onblocked = () => reject(new Error('本地存储被其他标签页占用'));
  });
  connection.catch(() => { connection = null; });
  return connection;
};

const complete = transaction => new Promise((resolve, reject) => {
  transaction.oncomplete = () => resolve();
  transaction.onerror = () => reject(transaction.error || new Error('本地存储事务失败'));
  transaction.onabort = () => reject(transaction.error || new Error('本地存储事务被中止'));
});

const putAll = async (storeName, records) => {
  if (!records.length) return;
  const db = await open();
  const transaction = db.transaction(storeName, 'readwrite');
  const store = transaction.objectStore(storeName);
  records.forEach(record => store.put(record));
  await complete(transaction);
};

const getAll = async storeName => {
  const db = await open();
  const transaction = db.transaction(storeName, 'readonly');
  const request = transaction.objectStore(storeName).getAll();
  await complete(transaction);
  return request.result;
};

export const localStore = {
  async available() {
    try { await open(); return true; } catch { return false; }
  },
  async saveRecipe(record) { await putAll('recipes', [record]); },
  async saveAssets(records) { await putAll('assets', records); },
  async setSetting(key, value) { await putAll('settings', [{ key, value }]); },
  async getSetting(key, fallback = null) {
    const settings = await getAll('settings');
    return settings.find(item => item.key === key)?.value ?? fallback;
  },
  async loadAll() {
    const [recipes, assets, settings] = await Promise.all([getAll('recipes'), getAll('assets'), getAll('settings')]);
    return { recipes, assets, settings };
  },
  async deleteRecipe(id) {
    const db = await open();
    const transaction = db.transaction(['recipes', 'assets'], 'readwrite');
    transaction.objectStore('recipes').delete(id);
    const cursorRequest = transaction.objectStore('assets').openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      if (cursor.value.recipeId === id) cursor.delete();
      cursor.continue();
    };
    await complete(transaction);
  },
  async clearAll() {
    const db = await open();
    const transaction = db.transaction(['recipes', 'assets', 'settings'], 'readwrite');
    ['recipes', 'assets', 'settings'].forEach(name => transaction.objectStore(name).clear());
    await complete(transaction);
  },
};
