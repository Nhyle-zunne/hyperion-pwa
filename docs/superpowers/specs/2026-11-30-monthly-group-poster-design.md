# Monthly Group Poster Generator

## Intent

Allow Hyperion administrators to celebrate every passer in a selected examination month on one Facebook-friendly portrait poster. Preserve real faces from uploaded photographs; never generate, retouch, or replace facial features.

## User experience

- Keep `/admin/posters` and the existing admin gate. Add two in-page tabs: **Individual** (existing editor unchanged) and **Group**.
- Group fields: month/year and a repeatable passer list with name, track, exam date, and original local photo. Support add, edit, remove, and reorder. Require all details and matching exam month before download.
- Draw the user-supplied style's essential hierarchy: navy/gold maritime theme, Hyperion anchor/logo, "PROUD PASSERS", month and licensure heading, equal-sized portrait cards with name/rank/date, and the proud/glory plus Facebook/website footer.
- Render one **2400 × 3000 PNG (4:5)** regardless of count. Choose columns and rows to balance readable card proportions; center incomplete final rows, keep all cards the same size, and preserve original photo pixels and aspect ratio without AI transformations.
- Use a responsive editing form and live canvas preview; download via the existing browser-only flow. Keep both tabs' unsaved state while switching.

## Approaches

1. **Selected: local Canvas template.** Reuses the PWA's renderer, file-upload and download patterns. Good privacy and exact source likeness; increasing counts naturally makes portraits/text smaller at a fixed Facebook aspect ratio.
2. Tall image with constant-size cards. Easier to read at very high counts, but becomes too long for the user's Facebook preference.
3. Multiple images or a collage service. Improves readability or reduces client work, but conflicts with the required single poster or unnecessarily uploads faces.

## Boundaries

- No new server endpoints, image uploads, database tables, authentication changes, new dependencies, or automatic social posting.
- Do not embed the example poster itself as a background; it contains sample people. Draw a new original template and reuse Hyperion's existing `public/logo.png`.
- No hard-coded passer count. Small and large groups must use the same export proportion, with honest preview of dense layouts.
- A monthly poster can grow dense. Display a warning for unusually large groups, but keep all passers and let the admin export the single image requested.
