/* Шар доступу до IndexedDB: сховища patterns (ключ id) і settings (ключ key). */
(function (root) {
  'use strict';
  var DB_NAME = 'beadloom', DB_VERSION = 2, dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('patterns')) db.createObjectStore('patterns', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'login' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }

  function run(store, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode);
        var result = fn(tx.objectStore(store));
        tx.oncomplete = function () { resolve(result && result.result !== undefined ? result.result : undefined); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error); };
      });
    });
  }

  root.DB = {
    savePattern: function (p) { return run('patterns', 'readwrite', function (s) { return s.put(p); }); },
    getPattern: function (id) { return run('patterns', 'readonly', function (s) { return s.get(id); }); },
    listPatterns: function () { return run('patterns', 'readonly', function (s) { return s.getAll(); }); },
    deletePattern: function (id) { return run('patterns', 'readwrite', function (s) { return s.delete(id); }); },
    getSetting: function (key) {
      return run('settings', 'readonly', function (s) { return s.get(key); }).then(function (r) { return r ? r.value : undefined; });
    },
    setSetting: function (key, value) { return run('settings', 'readwrite', function (s) { return s.put({ key: key, value: value }); }); }
  };
})(self);
