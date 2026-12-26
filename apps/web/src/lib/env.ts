export const WEB_ENV = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
  authMode:
    process.env.NEXT_PUBLIC_AUTH_MODE === "firebase" ? "firebase" : "dev",
  firebase: {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
    emulatorUrl: process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL ?? "",
  },
} as const;

export function isFirebaseConfigured(): boolean {
  return (
    WEB_ENV.authMode === "firebase" &&
    Boolean(
      WEB_ENV.firebase.apiKey &&
        WEB_ENV.firebase.authDomain &&
        WEB_ENV.firebase.projectId &&
        WEB_ENV.firebase.appId,
    )
  );
}
