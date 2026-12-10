# LifeDesk

LifeDesk is an offline-first Android organizer built with Ionic and Capacitor. The app starts with an empty library. Settings offers removable sample records for exploring the workflow.

- **Home** shows overdue records, upcoming deadlines, and quick actions.
- **Library** organizes documents, warranties, insurance policies, vehicle records, and household tasks. Each record can include a reference, notes, a date, and a PDF or image attachment.
- **Calendar** shows a month grid and an agenda. Completing a recurring item advances its due date while preserving the original day of the month when possible.
- **Insights** totals recorded expenses by month and category. Use **Import bank SMS** to paste a completed INR debit alert and link it to a record.
- **Budget** imports a Firebase Realtime Database JSON export and monthly Excel bill tables through a preview. Use **Review** to reconcile possible duplicates or assign years to workbook tabs. Confirmed payment links settle a bill without creating a second transaction. Imported Firebase debits and credits need classification before they affect expense and income totals.
- **Settings** manages Android due-date reminders, backup export and restore, and sample records.

Records and attachments live in app-local storage. Android Auto Backup is disabled. Exported backups contain readable record data and attachments. Restoring a backup replaces the local library after confirmation.

Budget files are selected on-device and the import requires no Firebase credentials. Keep private source files outside shared repositories and select them in **Insights → Open Budget → Import**. Budget data and review decisions are included in version 2 backups. Version 1 backups can still be restored.

To pull current data from the old SMS Budget app, open **Budget → Import → Pull from Firestore** and choose **Sign in with Google** on Android. Use the same account as the old app. Email and password sign-in also works with the old app’s Firebase environment file. LifeDesk reads transactions and plans from `sms-budget-app` and previews the results for local import.

Android Google sign-in builds use the untracked `android/app/google-services.json` file for `com.lifedesk.app` from `sms-budget-app`. Register the fingerprint of the certificate that signs the installed APK in the Firebase Android app settings.

## Development

Use Node.js 22, JDK 21, Android SDK Platform 36, and a current Android System WebView.

```sh
npm ci
npm test
npm run dev
```

## Android

Set `ANDROID_HOME` to your SDK path or configure `android/local.properties` in Android Studio. Build and sync the web assets before running Gradle.

```powershell
npm run android
cd android
.\gradlew.bat :app:assembleDebug :app:bundleRelease
```

The debug APK is generated at `android/app/build/outputs/apk/debug/app-debug.apk`. The unsigned release bundle is generated at `android/app/build/outputs/bundle/release/app-release.aab`.

Use Android Studio's **Generate Signed App Bundle** workflow with your Play upload key to prepare a signed bundle. Verify notification permission and delivery, file selection and sharing, and Android back navigation on a device before release.

[Capacitor Android documentation](https://capacitorjs.com/docs/android)
