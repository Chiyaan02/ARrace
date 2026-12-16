# 🏎️ AR CARD RACE — multiplayer AR car racing (ATM size card)

Card-ah camera-ku kaattina, real table mela colorful race track + cars varum. Friends-um join pannalaam.
Android Chrome-la run aagum. App install venaam. Server setup-um venaam (PeerJS peer-to-peer).

## 1) Host pannunga (camera-ku HTTPS kattayam)
**Netlify Drop (2 min, free):** https://app.netlify.com/drop → unzip panna `ARCardRace` folder-ah drag & drop → URL copy.
(GitHub Pages-um work aagum. File-ah direct open pannaa work aagadhu.)

## 2) Card print
- `print-cards/card-FRONT.png` → 85.6 × 54 mm (ATM size) la print. Matte paper/sticker best.
- Back side: `python tools/make_qr.py https://unga-site.netlify.app/` → `card-BACK.png` (QR) → print panni ottunga.
- Ellarum same card-ah use pannalaam, illa ovvoruthar kitta oru copy vechukkalaam — rendu-um work aagum.

## 3) Play
**Solo:** START → "SOLO vs BOTS" → card front kaattunga → 3-2-1-GO!
**Multiplayer (2–6 players):**
1. Oruthar "CREATE ROOM" → 4-letter code kidaikkum (host 👑)
2. Mathavanga QR scan pannittu "JOIN" + code type
3. Ellarum card-ah camera-la kaattunga (lobby-la ✅ varum)
4. Host "START RACE" → countdown → 3 laps race

## Controls (2 thumbs)
- Left: ◀ ▶ steer  |  Right: **GAS**, BRAKE, **N₂O** nitro (bar full aanadhum)
- Road-ku veliya pona slow aagum (grass); walls-la bump aagum; cars-ah mothalaam
- Phone-ah card-ku ~35–50 cm dhooram-la, track muzhusa frame-la theriyura maadhiri pidinga
- Card tracking konja neram poyidhuchuna track last position-la nikkum, race continue aagum

## Tips / Troubleshooting
- Nalla velicham, card flat-ah table-la, glossy reflection illama
- Multiplayer same WiFi-la best. Mobile data-la sila carriers-la connect aagaadhu → oru phone hotspot on panni ellarum adhula connect aagalaam
- Multiplayer-ku internet venum (PeerJS free signaling server-ah use pannudhu); solo-ku camera + page load mattum
- Sound ellam WebAudio synth (engine, skid, nitro, countdown, lap, fanfare) — 🔊 mute button irukku
- Error message START keezha red-la varum; screenshot anupunga

## Files
`index.html style.css game.js race-core.js` game • `assets/card.mind` image target (**card-FRONT.png maathina marubadiyum compile pannanum**)
`lib/` three.js + MindAR + PeerJS (offline copy) • `print-cards/` print-ready • `tools/make_qr.py`
