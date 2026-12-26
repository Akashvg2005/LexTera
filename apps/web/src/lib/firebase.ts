import { initializeApp, getApps, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  type Auth,
} from "firebase/auth";
import { isFirebaseConfigured, WEB_ENV } from "./env";

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let emulatorConnected = false;

export function getFirebaseAuth(): Auth | null {
  if (typeof window === "undefined" || !isFirebaseConfigured()) {
    return null;
  }

  if (!cachedApp) {
    cachedApp =
      getApps().length > 0
        ? getApps()[0]!
        : initializeApp({
            apiKey: WEB_ENV.firebase.apiKey,
            authDomain: WEB_ENV.firebase.authDomain,
            projectId: WEB_ENV.firebase.projectId,
            appId: WEB_ENV.firebase.appId,
          });
  }

  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
  }

  if (WEB_ENV.firebase.emulatorUrl && !emulatorConnected) {
    connectAuthEmulator(cachedAuth, WEB_ENV.firebase.emulatorUrl, {
      disableWarnings: true,
    });
    emulatorConnected = true;
  }

  return cachedAuth;
}

export function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}
