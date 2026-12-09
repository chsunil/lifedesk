const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('lifedesk', 1)
  request.onupgradeneeded = () => request.result.createObjectStore('desk')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

export async function load() {
  const db = await database
  return new Promise((resolve, reject) => {
    const request = db.transaction('desk').objectStore('desk').get('state')
    request.onsuccess = () => resolve(request.result ?? { records: [], currency: 'USD', reminders: false })
    request.onerror = () => reject(request.error)
  })
}

export async function save(state) {
  const db = await database
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('desk', 'readwrite')
    transaction.oncomplete = resolve
    transaction.onabort = () => reject(transaction.error ?? new Error('Save interrupted'))
    transaction.objectStore('desk').put(state, 'state')
  })
}
