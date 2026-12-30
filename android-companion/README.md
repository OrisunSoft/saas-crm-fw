# Founders Workplace — Android Companion (Hardware & Dialer Driver)

This native Android module connects directly to the Founders Workplace backend APIs so Android devices can:
1. Read daily foreground app usage (Instagram, Facebook, YouTube, Work apps) via `UsageStatsManager` (`PACKAGE_USAGE_STATS`).
2. Listen to Android Telephony / Dialer state (`READ_PHONE_STATE`, `RECORD_AUDIO`) to capture exact call start/end timing and upload call logs + audio to `/api/activity-tracker/sales-calls`.
3. Only upload after the employee has explicitly clicked **Start Tracking** in the app (`employee_tracking_consent`).

## Building the `.apk`
> Note: Compiling a signed `.apk` requires **Android Studio** or the **Android SDK + Gradle** (not installed on the current Windows workstation).

1. Open `android-companion/` in **Android Studio** (or install Android SDK Command-Line Tools + Gradle).
2. Set `API_BASE_URL` in `CallAndAppTrackerService.kt` to your backend URL (e.g., `https://pts-saas-backend.onrender.com/api`).
3. Run `./gradlew assembleRelease` (or **Build > Build Bundle(s) / APK(s) > Build APK(s)** in Android Studio) to generate `app-release.apk`.

## iPhone / iOS Note
Apple iOS does not support `.apk` files and restricts third-party apps from reading other apps' screen time or recording cellular phone calls. On iPhone, use the installable **PWA** from Safari (**Share > Add to Home Screen**).
