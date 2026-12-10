import { Injectable } from '@nestjs/common';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging, type MulticastMessage } from 'firebase-admin/messaging';
@Injectable()
export class FirebaseProviderService {
  enabled() {
    return process.env.FIREBASE_PUSH_ENABLED === 'true' && !!process.env.FIREBASE_PROJECT_ID;
  }
  async send(message: MulticastMessage) {
    const app =
      getApps().find((app) => app.name === 'reporting-push') ??
      initializeApp(
        { credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID },
        'reporting-push',
      );
    return getMessaging(app).sendEachForMulticast(message);
  }
}
