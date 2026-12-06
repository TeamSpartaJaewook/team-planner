// Firestore 저장소: LocalStore와 같은 인터페이스. 여러 사람이 동시에 편집하는 실시간 공유용.
// - 상태(state)는 항상 onSnapshot 결과로만 갱신한다(쓰기 → Firestore 로컬 캐시 즉시 반영 → 스냅샷 → 렌더).
// - 되돌리기는 '내가 바꾼 문서만' 이전 값으로 되쓴다(전체 스냅샷 복원 X → 다른 사람 변경을 지우지 않음).
(function (SM) {
  'use strict';

  const { COLLECTIONS, diffState, validate, clone, UNDO_LIMIT } = SM.store;
  const BATCH_LIMIT = 450; // Firestore 배치 최대 500건 → 여유 있게 분할

  class FirestoreStore {
    /**
     * @param {firebase.firestore.Firestore} db
     * @param {(err: Error) => void} onError 권한 거부·쓰기 실패 알림
     */
    constructor(db, onError) {
      this._db = db;
      this._onError = onError;
      this._listeners = new Set();
      this._undo = [];
      this._redo = [];
      this._docs = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));
      this._settings = null;
      this._state = null;
      this._notifyQueued = false;
      this._readyPromise = this._listen();
    }

    /** 컬렉션 4개 + 설정 문서 1개 구독. 전부 첫 응답이 오면 ready */
    _listen() {
      return new Promise((resolve, reject) => {
        const pending = new Set([...COLLECTIONS, 'meta']);
        const arrived = (key) => {
          if (!pending.delete(key) || pending.size > 0) return;
          this._rebuild();
          resolve();
        };
        const fail = (err) => {
          reject(err);
          this._onError(err);
        };
        COLLECTIONS.forEach((col) => {
          this._db.collection(col).onSnapshot((snap) => {
            this._docs[col] = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
            if (pending.size === 0) this._queueNotify();
            arrived(col);
          }, fail);
        });
        this._db.doc('meta/settings').onSnapshot((snap) => {
          this._settings = snap.exists ? snap.data() : null;
          if (pending.size === 0) this._queueNotify();
          arrived('meta');
        }, fail);
      });
    }

    _rebuild() {
      this._state = { version: 1, ...clone(this._docs), settings: this._settings ? clone(this._settings) : null };
    }

    /** 한 번의 배치 쓰기가 컬렉션별 스냅샷 여러 개로 오므로 한 프레임에 모아 1회만 알림 */
    _queueNotify() {
      if (this._notifyQueued) return;
      this._notifyQueued = true;
      requestAnimationFrame(() => {
        this._notifyQueued = false;
        this._rebuild();
        if (this.isEmpty()) return;
        this._listeners.forEach((fn) => fn(this._state));
      });
    }

    ready() {
      return this._readyPromise;
    }

    /** 데이터베이스가 비어 있음(설정 문서 없음) → 초기 데이터 업로드 필요 */
    isEmpty() {
      return !this._state || !this._state.settings;
    }

    getState() {
      if (!this._state) throw new Error('FirestoreStore: ready() 전에 getState() 호출');
      return this._state;
    }

    subscribe(listener) {
      this._listeners.add(listener);
      return () => this._listeners.delete(listener);
    }

    mutate(label, recipe) {
      const prev = this.getState();
      const draft = clone(prev);
      recipe(draft);
      validate(draft);
      const changes = diffState(prev, draft);
      if (changes.length === 0) return changes;
      const inverse = changes.map((c) => ({ ...c, doc: this._docOf(prev, c) }));
      this._undo.push({ label, forward: changes, inverse });
      if (this._undo.length > UNDO_LIMIT) this._undo.shift();
      this._redo = [];
      this._lastWrite = this._write(changes);
      return changes;
    }

    undo() {
      const entry = this._undo.pop();
      if (!entry) return null;
      this._redo.push(entry);
      this._write(entry.inverse);
      return entry.label;
    }

    redo() {
      const entry = this._redo.pop();
      if (!entry) return null;
      this._undo.push(entry);
      this._write(entry.forward);
      return entry.label;
    }

    /** 전체 교체(가져오기/초기화): 없어진 문서는 삭제된다. 저장 완료 Promise 반환 */
    replaceAll(label, state) {
      validate(state);
      if (this.isEmpty()) return this._write(diffState(emptyState(), state));
      this._lastWrite = Promise.resolve();
      this.mutate(label, (draft) => {
        Object.keys(draft).forEach((k) => delete draft[k]);
        Object.assign(draft, clone(state));
      });
      return this._lastWrite;
    }

    /** 초기 데이터 업로드(빈 DB 전용). 완료 Promise 반환 */
    uploadSeed(seed) {
      validate(seed);
      return this._write(diffState(emptyState(), seed));
    }

    /** 변경 직전 문서 값(없으면 null) */
    _docOf(state, change) {
      if (change.collection === 'meta') return clone(state.settings);
      const doc = state[change.collection].find((d) => d.id === change.id);
      return doc ? clone(doc) : null;
    }

    _write(changes) {
      const jobs = [];
      for (let i = 0; i < changes.length; i += BATCH_LIMIT) {
        const batch = this._db.batch();
        changes.slice(i, i + BATCH_LIMIT).forEach((c) => {
          const ref = c.collection === 'meta' ? this._db.doc('meta/settings') : this._db.collection(c.collection).doc(c.id);
          if (c.doc === null) batch.delete(ref);
          else batch.set(ref, clone(c.doc)); // clone: undefined 필드 제거(Firestore는 undefined 거부)
        });
        jobs.push(batch.commit());
      }
      return Promise.all(jobs).catch((err) => {
        this._onError(err);
        throw err;
      });
    }
  }

  /** 비교 기준용 빈 상태 */
  function emptyState() {
    return { members: [], projects: [], tasks: [], assignments: [], settings: null };
  }

  SM.store.FirestoreStore = FirestoreStore;
})(window.SM = window.SM || {});
