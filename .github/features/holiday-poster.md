# Holiday poster

On startup, both the mobile and desktop app show the festive padel poster after onboarding. Closing it remembers the dismissal in browser storage, shared by both layouts within the same deployment. Clearing browser storage allows it to appear again.

## Acceptance

- No saved dismissal + app startup after onboarding => poster appears centered in the viewport with a close button at its top right.
- Close the poster => it disappears and reopening either layout in the same browser does not show it again.
- Reload before closing => poster appears again.
- The poster fits within narrow and short viewports, and its close button is keyboard accessible.
