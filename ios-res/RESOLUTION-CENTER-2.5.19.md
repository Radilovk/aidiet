# Отговор към Apple — отказ по 2.5.19 (чернова, НЕ е изпратена)

Изпраща се само след изричното решение на собственика: App Store Connect → Nutriin → App Review → съобщението →
Reply. Заедно с нов build (5), избран във версията, и „Submit for Review“ отново.

---

Hello,

Thank you for the review. We have removed the functionality that caused the issue under Guideline 2.5.19.

In the new build (1.0.0, build 5):

- The in-app web content update mechanism has been removed completely. The app no longer includes any updater
  plugin and cannot download or replace its code or web content after installation. All HTML, JavaScript and
  CSS ship inside the reviewed binary; any change to the app will only reach users through a new version
  submitted to App Review.
- All third-party JavaScript (Firebase Authentication) is now bundled inside the app. The app does not load
  executable code from any remote server.
- The server-controlled "tester" mode and all hidden developer/diagnostic commands have been removed.
- Unused native components (push notifications, camera plugin) and web pages that the app never opens have been
  removed from the binary. Every feature in the app is visible to all users and is described, screen by screen,
  in the App Review notes; there are no hidden, dormant or undocumented features.

The app only downloads data from our server (the user's nutrition plan and account data), which is displayed
by the code included in the binary.

The demo account in App Review Information is unchanged and active.

Thank you,
Biocode
