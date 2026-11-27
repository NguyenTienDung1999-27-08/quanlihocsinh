import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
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
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';
import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-storage.js';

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
export const db = getFirestore(app);
export const storage = getStorage(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function loginWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export function loginWithEmail(email, password) {
  return signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
}

export function logoutUser() {
  return signOut(auth);
}

export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

const SUPER_ADMIN_EMAIL = 'nguyendungtien24@gmail.com';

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
  const q = query(collection(db, 'students'), where('email', '==', cleanEmail));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
}

export async function getPendingByEmail(email) {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return null;
  const q = query(collection(db, 'pending_students'), where('email', '==', cleanEmail));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  const d = snap.docs[0];
  return { id: d.id, ...d.data() };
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
  const [
    levelsSnap,
    classesSnap,
    studentsSnap,
    assignmentsSnap,
    submissionsSnap,
    attendanceSnap,
    pendingSnap,
    staffSnap,
    settingsSnap
  ] = await Promise.all([
    getDocs(collection(db, 'levels')),
    getDocs(collection(db, 'classes')),
    getDocs(collection(db, 'students')),
    getDocs(collection(db, 'assignments')),
    getDocs(collection(db, 'submissions')),
    getDocs(collection(db, 'attendance')),
    getDocs(collection(db, 'pending_students')),
    getDocs(collection(db, 'staff_permissions')),
    getDoc(doc(db, 'settings', 'general'))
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
    settings: settingsSnap.exists() ? settingsSnap.data() : null
  };
}

export async function loadStudentPortalData(student) {
  const classId = student.classId;
  const [
    classSnap,
    classmatesSnap,
    assignmentsSnap,
    submissionsSnap,
    settingsSnap
  ] = await Promise.all([
    getDoc(doc(db, 'classes', classId)),
    getDocs(query(collection(db, 'students'), where('classId', '==', classId))),
    getDocs(query(collection(db, 'assignments'), where('classIds', 'array-contains', classId))),
    getDocs(query(collection(db, 'submissions'), where('classId', '==', classId))),
    getDoc(doc(db, 'settings', 'general'))
  ]);

  return {
    cls: classSnap.exists() ? { id: classSnap.id, ...classSnap.data() } : null,
    classmates: classmatesSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    assignments: assignmentsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    submissions: submissionsSnap.docs.map(d => ({ id: d.id, ...d.data() })),
    settings: settingsSnap.exists() ? settingsSnap.data() : null
  };
}

export async function saveSettings(data) {
  await setDoc(doc(db, 'settings', 'general'), data, { merge: true });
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
  const docRef = await addDoc(collection(db, 'students'), {
    ...student,
    email: (student.email || '').trim().toLowerCase(),
    createdAt: serverTimestamp()
  });
  return docRef.id;
}

export async function deleteStudent(studentId) {
  await deleteDoc(doc(db, 'students', String(studentId)));
}

export async function addPendingStudent(pending) {
  const docRef = await addDoc(collection(db, 'pending_students'), {
    ...pending,
    email: (pending.email || '').trim().toLowerCase(),
    createdAt: serverTimestamp()
  });
  return docRef.id;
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

export async function uploadMaterialFile(file) {
  const safeName = file.name.replace(/[^\w.\-() ]+/g, '_');
  const path = `materials/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file);
  const url = await getDownloadURL(storageRef);
  return { name: file.name, path, url };
}

export async function uploadStudentAudio(blob, studentId, assignmentId, lineId) {
  const path = `student_audio/${studentId}/${assignmentId}/line_${lineId}_${Date.now()}.webm`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, blob, { contentType: blob.type || 'audio/webm' });
  const url = await getDownloadURL(storageRef);
  return { path, url };
}
