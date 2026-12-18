# Timeline Mileage (spec v1.7)

Installable offline PWA. Imports Google Maps Timeline exports on your device, finds outbound and return legs to approved Springbrook destinations, and prepares mileage reports. No server, no Google API.

## Deploy (GitHub Pages)
1. Upload every file in this folder to the root of the `timeline-mileage` repository (replace the old files).
2. Settings > Pages > Deploy from a branch > `main` > `/ (root)`.
3. Open https://jimperry-panda2770.github.io/timeline-mileage/ and install it.
4. For future updates, bump the cache name in `sw.js` (currently `timeline-mileage-v3`) so installed copies refresh.

**Upgrade note:** v1.7 uses a new data format. The first load clears any data from the earlier test build. Real data entered before this should be re-imported.

## Workflow
1. Home > import a quarterly Timeline.json. Confirm the detected home location.
2. Places > name each place (use "Verify on Google Maps") and approve the customer destinations.
3. Trips > review each leg: confirm the passenger, check mileage, approve. Missing legs appear as tentative records.
4. Reports > choose period, template, columns and format (Excel, PDF, CSV), certify, finalize.
5. Tick Submitted and Paid in the report history. Back up from Settings after each session.

## Overlapping exports
Google re-segments Timeline each time you export, so the same outing has slightly different timestamps in overlapping files. The app matches outings by time overlap, so importing overlapping quarters (or the same file twice) does not create duplicate legs. Your approvals and edits are kept.
