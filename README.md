# LifeDesk

LifeDesk is an offline-first Android organizer built with Ionic and Capacitor. The app starts with an empty library. Settings offers removable sample records for exploring the workflow.

- **Home** shows overdue records, upcoming deadlines, and quick actions.
- **Library** organizes documents, warranties, insurance policies, vehicle records, and household tasks. Each record can include a reference, notes, a date, and a PDF or image attachment.
- **Calendar** shows a month grid and an agenda. Completing a recurring item advances its due date while preserving the original day of the month when possible.
- **Insights** totals recorded expenses by month and category. Select a display currency in Settings. The app does not perform currency conversion.
- **Settings** manages Android due-date reminders, backup export and restore, and sample records.

Records and attachments live in app-local storage. Android Auto Backup is disabled. Exported backups contain readable record data and attachments. Restoring a backup replaces the local library after confirmation.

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
