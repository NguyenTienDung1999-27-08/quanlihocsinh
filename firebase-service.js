import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  updatePassword,
  EmailAuthProvider,
  linkWithCredential,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyCOs1LSaQK4KhTXy4l7kNVxbbAzFuKB5-k",
  authDomain: "quanlihocsinh-7d583.firebaseapp.com",
  projectId: "quanlihocsinh-7d583",
  storageBucket: "quanlihocsinh-7d583.firebasestorage.app",
  messagingSenderId: "555257145407",
  appId: "1:555257145407:web:19df0f1e92fe3ac0f7308a"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});
export const db = getFirestore(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const SUPER_ADMIN_EMAIL = 'nguyendungtien24@gmail.com';

export function checkRedirectResult() {
  return getRedirectResult(auth);
}

export async function loginWithGoogle() {
  const ua = navigator.userAgent || '';
  const isWebView = /(FBAN|FBAV|Zalo|Instagram|Line|MicroMessenger|; wv\))/i.test(ua);
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (isWebView) {
    throw new Error('Trình duyệt trong Zalo/Facebook chặn đăng nhập Google. Vui lòng mở bằng Chrome hoặc Safari!');
  }
  try {
    return await signInWithPopup(auth, googleProvider);
  } catch (e) {
    const code = e?.code || '';
    if (code === 'auth/popup-blocked' || (isMobile && code === 'auth/popup-closed-by-user')) {
      return await signInWithRedirect(auth, googleProvider);
    }
    throw e;
  }
}
export const fbSignInWithGoogle = loginWithGoogle;

export function loginWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export async function registerStudentAccount(email, password, displayName) {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (displayName && cred.user) {
    await updateProfile(cred.user, { displayName: displayName.trim() });
  }
  return cred;
}

export function sendResetPassword(email) {
  return sendPasswordResetEmail(auth, (email || '').trim().toLowerCase());
}

export function logoutUser() {
  return signOut(auth);
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function getStaffPermission(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    try {
      const snap = await getDoc(doc(db, 'staff_permissions', cleanEmail));
      if (snap.exists()) {
        return { id: snap.id, ...snap.data(), email: cleanEmail, role: 'Admin', allowedClasses: ['ALL'] };
      }
    } catch (_) {}
    return { id: cleanEmail, email: cleanEmail, name: 'Super Admin', role: 'Admin', allowedClasses: ['ALL'] };
  }
  const snap = await getDoc(doc(db, 'staff_permissions', cleanEmail));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function getStudentByEmail(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const snap = await getDoc(doc(db, 'students', cleanEmail));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export async function getPendingByEmail(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const snap = await getDoc(doc(db, 'pending_students', cleanEmail));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

export function subscribeToStudentDoc(email, callback) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return () => {};
  return onSnapshot(
    doc(db, 'students', cleanEmail),
    (snap) => {
      callback(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    },
    (err) => {
      console.warn('subscribeToStudentDoc error:', err);
    }
  );
}

export function subscribeTeacherCollections({
  onPending,
  onClasses,
  onStudents,
  onAssignments,
  onSubmissions,
  onLibrary,
  onVocabGames
}) {
  const unsubs = [];
  if (onPending) {
    unsubs.push(onSnapshot(collection(db, 'pending_students'), (snap) => {
      onPending(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onClasses) {
    unsubs.push(onSnapshot(collection(db, 'classes'), (snap) => {
      onClasses(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onStudents) {
    unsubs.push(onSnapshot(collection(db, 'students'), (snap) => {
      onStudents(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onAssignments) {
    unsubs.push(onSnapshot(collection(db, 'assignments'), (snap) => {
      onAssignments(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onSubmissions) {
    unsubs.push(onSnapshot(collection(db, 'submissions'), (snap) => {
      onSubmissions(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onLibrary) {
    unsubs.push(onSnapshot(collection(db, 'shared_library'), (snap) => {
      onLibrary(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }));
  }
  if (onVocabGames) {
    try {
      unsubs.push(onSnapshot(
        collection(db, 'vocab_games'),
        (snap) => { onVocabGames(snap.docs.map(d => ({ id: d.id, ...d.data() }))); },
        (err) => { console.warn('onVocabGames warning:', err?.code || err?.message || err); onVocabGames([]); }
      ));
    } catch (err) {
      console.warn('onVocabGames init warning:', err?.message || err);
    }
  }
  return () => unsubs.forEach(u => { try { u(); } catch (_) {} });
}

export function subscribeStudentVocabGames(classId, callback) {
  if (!classId || !callback) return () => {};
  try {
    return onSnapshot(
      query(collection(db, 'vocab_games'), where('classId', '==', classId)),
      (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('subscribeStudentVocabGames warning:', err?.code || err?.message || err);
        callback([]);
      }
    );
  } catch (err) {
    console.warn('subscribeStudentVocabGames init warning:', err?.message || err);
    return () => {};
  }
}

export function subscribeVocabConfig(callback) {
  if (!callback) return () => {};
  try {
    return onSnapshot(
      doc(db, 'settings', 'vocab_config'),
      (snap) => {
        callback(snap.exists() ? snap.data() : {});
      },
      (err) => {
        console.warn('subscribeVocabConfig warning:', err?.code || err?.message || err);
        callback({});
      }
    );
  } catch (err) {
    console.warn('subscribeVocabConfig init warning:', err?.message || err);
    return () => {};
  }
}

export async function loadClassesList() {
  const snap = await getDocs(collection(db, 'classes'));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function loadPublicBootstrap() {
  const result = { settings: null, classes: [] };
  try {
    const sSnap = await getDoc(doc(db, 'settings', 'general'));
    if (sSnap.exists()) result.settings = sSnap.data();
  } catch (_) {}
  try {
    const cSnap = await getDocs(collection(db, 'classes'));
    result.classes = cSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (_) {}
  return result;
}

export async function loadTeacherPortalData() {
  const safeRun = async (label, promise, fallback) => {
    try {
      return await promise;
    } catch (err) {
      console.warn(`loadTeacherPortalData [${label}] warning:`, err?.code || err?.message || err);
      return fallback;
    }
  };

  const [
    levelsSnap,
    classesSnap,
    studentsSnap,
    assignmentsSnap,
    submissionsSnap,
    attendanceSnap,
    pendingSnap,
    staffSnap,
    librarySnap,
    vocabGamesSnap,
    settingsSnap,
    vocabConfigSnap
  ] = await Promise.all([
    getDocs(collection(db, 'levels')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'students')),
    getDocs(collection(db, 'assignments')),
    getDocs(collection(db, 'submissions')),
    getDocs(collection(db, 'attendance')),
    getDocs(collection(db, 'pending_students')),
    getDocs(collection(db, 'staff_permissions')),
    getDocs(collection(db, 'shared_library')),
    safeRun('vocab_games', getDocs(collection(db, 'vocab_games')), null),
    safeRun('settings', getDoc(doc(db, 'settings', 'general')), null),
    safeRun('vocab_config', getDoc(doc(db, 'settings', 'vocab_config')), null)
  ]);

  const staffPermissions = staffSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (!staffPermissions.some(s => (s.email || '').toLowerCase() === SUPER_ADMIN_EMAIL)) {
    staffPermissions.unshift({
      id: SUPER_ADMIN_EMAIL,
      email: SUPER_ADMIN_EMAIL,
      name: 'Super Admin',
      role: 'Admin',
      allowedClasses: ['ALL']
    });
  }

  return {
    levels: levelsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    classes: classesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    students: studentsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    assignments: assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    submissions: submissionsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    attendance: attendanceSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    pendingStudents: pendingSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    staffPermissions,
    sharedLibrary: librarySnap.docs.map(d => ({ id: d.id, ...d.data() })),
    vocabGames: vocabGamesSnap ? vocabGamesSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [],
    settings: settingsSnap && settingsSnap.exists() ? settingsSnap.data() : {},
    vocabConfig: vocabConfigSnap && vocabConfigSnap.exists() ? vocabConfigSnap.data() : {}
  };
}

export async function loadStudentPortalData(student) {
  const stuObj = (student && typeof student === 'object') ? student : { classId: String(student || '') };
  const classId = stuObj.classId;
  const cleanEmail = (stuObj.email || stuObj.id || '').trim().toLowerCase();

  const safeRun = async (label, promise, fallback) => {
    try {
      return await promise;
    } catch (err) {
      console.warn(`loadStudentPortalData [${label}] warning:`, err?.code || err?.message || err);
      return fallback;
    }
  };

  const [
    classSnap,
    classmatesSnap,
    assignmentsSnap,
    submissionsSnap,
    vocabGamesSnap,
    settingsSnap,
    vocabConfigSnap
  ] = await Promise.all([
    classId ? safeRun('class', getDoc(doc(db, 'classes', classId)), null) : Promise.resolve(null),
    classId ? safeRun('classmates', getDocs(query(collection(db, 'students'), where('classId', '==', classId))), null) : Promise.resolve(null),
    classId ? safeRun('assignments', getDocs(query(collection(db, 'assignments'), where('classIds', 'array-contains', classId))), null) : Promise.resolve(null),
    cleanEmail ? safeRun('submissions', getDocs(query(collection(db, 'submissions'), where('studentEmail', '==', cleanEmail))), null) : Promise.resolve(null),
    classId ? safeRun('vocab_games', getDocs(query(collection(db, 'vocab_games'), where('classId', '==', classId))), null) : Promise.resolve(null),
    safeRun('settings', getDoc(doc(db, 'settings', 'general')), null),
    safeRun('vocab_config', getDoc(doc(db, 'settings', 'vocab_config')), null)
  ]);

  return {
    cls: classSnap && classSnap.exists() ? { id: classSnap.id, ...classSnap.data() } : null,
    classmates: classmatesSnap ? classmatesSnap.docs.map(d => ({ id: d.id, ...d.data() })) : ((stuObj.id || stuObj.email) ? [stuObj] : []),
    assignments: assignmentsSnap ? assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [],
    submissions: submissionsSnap ? submissionsSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [],
    vocabGames: vocabGamesSnap ? vocabGamesSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [],
    settings: settingsSnap && settingsSnap.exists() ? settingsSnap.data() : {},
    vocabConfig: vocabConfigSnap && vocabConfigSnap.exists() ? vocabConfigSnap.data() : {}
  };
}

export async function saveSettings(data) {
  await setDoc(doc(db, 'settings', 'general'), data, { merge: true });
}

export async function updateCurrentUserProfile(displayName, phone, isStaff, email) {
  const cleanName = (displayName || '').trim();
  const cleanPhone = (phone || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (auth.currentUser && cleanName) {
    await updateProfile(auth.currentUser, { displayName: cleanName });
  }
  if (cleanEmail) {
    const colName = isStaff ? 'staff_permissions' : 'students';
    await setDoc(doc(db, colName, cleanEmail), {
      name: cleanName,
      phone: cleanPhone,
      updatedAt: serverTimestamp()
    }, { merge: true });
  }
}

export async function setOrUpdatePassword(newPassword) {
  const user = auth.currentUser;
  if (!user) throw new Error('Chưa đăng nhập.');
  const hasPasswordProvider = (user.providerData || []).some(p => p.providerId === 'password');
  if (hasPasswordProvider) {
    await updatePassword(user, newPassword);
    return;
  }
  try {
    const cred = EmailAuthProvider.credential(user.email, newPassword);
    await linkWithCredential(user, cred);
  } catch (e) {
    if (e && e.code === 'auth/provider-already-linked') {
      await updatePassword(user, newPassword);
    } else {
      throw e;
    }
  }
}

export async function upsertStaffPermission(staff) {
  const email = staff.email.trim().toLowerCase();
  await setDoc(doc(db, 'staff_permissions', email), {
    ...staff,
    email,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function deleteStaffPermission(email) {
  await deleteDoc(doc(db, 'staff_permissions', email.trim().toLowerCase()));
}

export async function createLevel(level) {
  await setDoc(doc(db, 'levels', level.id), level);
}

export async function createClass(cls) {
  await setDoc(doc(db, 'classes', cls.id), {
    ...cls,
    createdAt: serverTimestamp()
  });
}

export async function deleteClass(clsId) {
  await deleteDoc(doc(db, 'classes', clsId));
}

export async function addStudent(student) {
  const cleanEmail = (student.email || '').trim().toLowerCase();
  const docId = cleanEmail || String(Date.now());
  await setDoc(doc(db, 'students', docId), {
    ...student,
    id: docId,
    email: cleanEmail,
    createdAt: serverTimestamp()
  }, { merge: true });
  return docId;
}

export async function deleteStudent(studentId) {
  await deleteDoc(doc(db, 'students', String(studentId)));
}

export async function addPendingStudent(pending) {
  const cleanEmail = (pending.email || '').trim().toLowerCase();
  const docId = cleanEmail || ('p' + Date.now());
  await setDoc(doc(db, 'pending_students', docId), {
    ...pending,
    id: docId,
    email: cleanEmail,
    updatedAt: serverTimestamp()
  }, { merge: true });
  return docId;
}

export async function deletePendingStudent(pid) {
  await deleteDoc(doc(db, 'pending_students', String(pid)));
}

export async function createAssignment(assign) {
  const idStr = String(assign.id);
  await setDoc(doc(db, 'assignments', idStr), {
    ...assign,
    id: idStr,
    createdAt: serverTimestamp()
  });
  return idStr;
}

export async function updateAssignment(assignId, data) {
  await updateDoc(doc(db, 'assignments', String(assignId)), {
    ...data,
    updatedAt: serverTimestamp()
  });
}

export async function deleteAssignment(assignId) {
  await deleteDoc(doc(db, 'assignments', String(assignId)));
}

export async function deleteSubmissionsByAssignment(assignId) {
  const q = query(collection(db, 'submissions'), where('assignmentId', '==', String(assignId)));
  const snap = await getDocs(q);
  await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
}

export async function saveLibraryItem(item) {
  const idStr = String(item.id);
  await setDoc(doc(db, 'shared_library', idStr), {
    ...item,
    id: idStr,
    updatedAt: serverTimestamp()
  }, { merge: true });
  return idStr;
}

export async function deleteLibraryItem(itemId) {
  await deleteDoc(doc(db, 'shared_library', String(itemId)));
}

export async function saveSubmission(sub) {
  const idStr = String(sub.id);
  await setDoc(doc(db, 'submissions', idStr), {
    ...sub,
    id: idStr,
    createdAt: serverTimestamp()
  }, { merge: true });
  return idStr;
}

export async function saveAttendance(classId, date, records) {
  const docId = `${classId}_${date}`;
  await setDoc(doc(db, 'attendance', docId), {
    classId,
    date,
    records,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function saveVocabGame(game) {
  const idStr = String(game.id || ('vg_' + Date.now()));
  await setDoc(doc(db, 'vocab_games', idStr), {
    ...game,
    id: idStr,
    updatedAt: serverTimestamp()
  }, { merge: true });
  return idStr;
}

export async function updateVocabGameStatus(vgId, status) {
  await setDoc(doc(db, 'vocab_games', String(vgId)), {
    status,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function deleteVocabGameDoc(vgId) {
  await deleteDoc(doc(db, 'vocab_games', String(vgId)));
}

export async function saveVocabConfig(data) {
  await setDoc(doc(db, 'settings', 'vocab_config'), {
    ...data,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function updateVocabLivePlayer(gameId, uid, playerData) {
  await setDoc(doc(db, 'vocab_games', String(gameId), 'live_players', String(uid)), {
    ...playerData,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export function subscribeVocabLivePlayers(gameId, callback) {
  if (!gameId || !callback) return () => {};
  try {
    return onSnapshot(
      collection(db, 'vocab_games', String(gameId), 'live_players'),
      (snap) => {
        callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('subscribeVocabLivePlayers warning:', err?.code || err?.message || err);
        callback([]);
      }
    );
  } catch (err) {
    console.warn('subscribeVocabLivePlayers init warning:', err?.message || err);
    return () => {};
  }
}

export async function uploadAudioToCloudinary(fileOrBlob, filename = 'audio.webm') {
  const formData = new FormData();
  formData.append('file', fileOrBlob, filename);
  formData.append('upload_preset', 'pc6wylma');
  formData.append('folder', 'tienganhcovan');
  try {
    const res = await fetch('https://api.cloudinary.com/v1_1/glou1rhf/video/upload', {
      method: 'POST',
      body: formData
    });
    const data = await res.json();
    if (!res.ok || !data.secure_url) {
      throw new Error(data?.error?.message || 'Upload audio lên Cloudinary thất bại.');
    }
    return data.secure_url;
  } catch (err) {
    console.error('Cloudinary upload error:', err);
    throw err;
  }
}
