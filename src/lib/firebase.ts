import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore/lite'

const env = import.meta.env
export const configured = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_APP_ID)
const projectId = env.VITE_FIREBASE_PROJECT_ID || 'yd-aut-service'

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'missing',
  appId: env.VITE_FIREBASE_APP_ID || 'missing',
  projectId,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`,
}
const app = initializeApp(firebaseConfig)

export const auth = getAuth(app)
export const db = getFirestore(app) // REST-based lite SDK: no streaming connection, fits the manual refresh/update model
