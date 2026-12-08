// TC(테스트 케이스) 저장소: 일정 데이터(store.js)와 완전히 분리
// - 시트 가져오기/전체 교체(replaceAll)가 TC를 지우지 않도록 별도 컬렉션·별도 구독
// - TC 구독이 실패해도(보안 규칙 미배포 등) 일정 화면은 그대로 동작, TC 탭에만 오류 표시
//
// Firestore
//   tcs/{id}       목록용 문서(이미지 없음)
//   tcImages/{id}  사진 1장 = 문서 1개 { tcId, data(dataURL), createdBy } — 상세를 열 때만 읽음
(function (SM) {
  'use strict';

  const STATUSES = [
    { id: 'open', name: '미처리' },
    { id: 'done', name: '처리완료' },
    { id: 'later', name: '나중에' },
    { id: 'pass', name: '패스' },
  ];
  const TYPES = ['버그', '개선', '요청', '기타'];
  const PRIORITIES = [
    { id: 'high', name: '높음' },
    { id: 'mid', name: '보통' },
    { id: 'low', name: '낮음' },
  ];
  const MAX_IMAGES = 5;
  const MAX_IMAGE_CHARS = 700000; // dataURL 길이 상한(Firestore 문서 1MiB 제한 아래로)

  const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

  /** 이미지 파일 → 줄인 JPEG dataURL (긴 변 1600px부터, 상한을 넘으면 더 줄임) */
  async function compressImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`이미지를 읽을 수 없습니다: ${file.name || '붙여넣은 이미지'}`));
        el.src = url;
      });
      let max = 1600;
      let quality = 0.8;
      for (let i = 0; i < 8; i++) {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const g = canvas.getContext('2d');
        g.fillStyle = '#fff'; // 투명 PNG → JPEG 검은 배경 방지
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', quality);
        if (data.length <= MAX_IMAGE_CHARS) return data;
        max = Math.round(max * 0.8);
        quality = Math.max(0.5, quality - 0.08);
      }
      throw new Error('이미지가 너무 커서 줄이지 못했습니다');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** 공통: 구독자 관리 */
  class Base {
    constructor() {
      this._listeners = new Set();
      this._list = [];
      this._error = null;
      this._loaded = false;
    }
    list() { return this._list; }
    error() { return this._error; }
    loaded() { return this._loaded; }
    subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }
    _emit() { this._listeners.forEach((fn) => fn()); }
  }

  /** Firestore 실시간 공유 */
  class FirestoreTcStore extends Base {
    constructor(db, email) {
      super();
      this._db = db;
      this._email = email.toLowerCase();
      db.collection('tcs').onSnapshot((snap) => {
        this._list = snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort(byNewest);
        this._error = null;
        this._loaded = true;
        this._emit();
      }, (err) => {
        console.error('[TC]', err);
        this._error = err;
        this._loaded = true;
        this._emit();
      });
    }

    /** TC 등록: 사진 문서들을 먼저 쓰고 TC 문서를 쓴다(한 배치) */
    async add(tc, images) {
      const ref = this._db.collection('tcs').doc();
      const batch = this._db.batch();
      images.forEach((data, i) => {
        batch.set(this._db.collection('tcImages').doc(`${ref.id}_${i}`), { tcId: ref.id, data, createdBy: this._email });
      });
      batch.set(ref, { ...tc, imageCount: images.length, createdBy: this._email, createdAt: Date.now() });
      await batch.commit();
      return ref.id;
    }

    setStatus(id, status) {
      return this._db.collection('tcs').doc(id).update({ status, statusBy: this._email, statusAt: Date.now() });
    }

    async remove(id) {
      const tc = this._list.find((t) => t.id === id);
      const batch = this._db.batch();
      for (let i = 0; i < (tc ? tc.imageCount || 0 : 0); i++) batch.delete(this._db.collection('tcImages').doc(`${id}_${i}`));
      batch.delete(this._db.collection('tcs').doc(id));
      await batch.commit();
    }

    async images(id) {
      const tc = this._list.find((t) => t.id === id);
      const n = tc ? tc.imageCount || 0 : 0;
      const snaps = await Promise.all(Array.from({ length: n }, (_, i) => this._db.collection('tcImages').doc(`${id}_${i}`).get()));
      return snaps.filter((s) => s.exists).map((s) => s.data().data);
    }

    canDelete(tc, isAdmin) { return isAdmin || tc.createdBy === this._email; }
  }

  /** ?local=1: 이 브라우저에만 저장 */
  class LocalTcStore extends Base {
    constructor(key = 'sm_tc_v1') {
      super();
      this._key = key;
      const raw = JSON.parse(localStorage.getItem(key) || '{"tcs":[],"images":{}}');
      this._data = { tcs: raw.tcs || [], images: raw.images || {} };
      this._list = [...this._data.tcs].sort(byNewest);
      this._loaded = true;
    }

    _save() {
      localStorage.setItem(this._key, JSON.stringify(this._data)); // 용량 초과 시 QuotaExceededError → 호출부에서 알림
      this._list = [...this._data.tcs].sort(byNewest);
      this._emit();
    }

    add(tc, images) {
      const id = SM.store.newId('tc');
      this._data.tcs.push({ ...tc, id, imageCount: images.length, createdBy: '', createdAt: Date.now() });
      if (images.length) this._data.images[id] = images;
      try {
        this._save();
      } catch (err) {
        this._data.tcs = this._data.tcs.filter((t) => t.id !== id);
        delete this._data.images[id];
        throw err;
      }
      return Promise.resolve(id);
    }

    setStatus(id, status) {
      const tc = this._data.tcs.find((t) => t.id === id);
      if (!tc) return Promise.reject(new Error('TC가 없습니다'));
      Object.assign(tc, { status, statusAt: Date.now() });
      this._save();
      return Promise.resolve();
    }

    remove(id) {
      this._data.tcs = this._data.tcs.filter((t) => t.id !== id);
      delete this._data.images[id];
      this._save();
      return Promise.resolve();
    }

    images(id) { return Promise.resolve(this._data.images[id] || []); }
    canDelete() { return true; }
  }

  SM.tc = { STATUSES, TYPES, PRIORITIES, MAX_IMAGES, compressImage, FirestoreTcStore, LocalTcStore };
})(window.SM = window.SM || {});
