"""Dummy knowledge sheets for every product on the ProShop website.

Keys are the Django Product._id values, so the chat can return productIds the
storefront already renders. Live fields (name, price, stock, rating) come from
the Django DB at ingest time; this file adds the store-written context a RAG
advisor needs: specs, use cases, problems the product solves, and hint keywords.
"""

EXTRA = {
    1: dict(specs="Bluetooth 5.0, H1 chip, up to 5h listening (24h with case), Siri voice control, charging case",
            use_cases="commuting, calls, gym, everyday music with an iPhone",
            problems="tangled wired earphones, hands-free calls, quick pairing with Apple devices",
            hints="earbuds, earphones, wireless, apple, iphone, airpods, gift"),
    2: dict(specs="5.8-inch Super Retina XDR OLED, A13 Bionic, 256GB storage, triple 12MP camera (wide, ultra-wide, telephoto), Face ID",
            use_cases="photography on the go, business, social media, mobile gaming",
            problems="old slow phone, poor low-light photos, running out of storage",
            hints="smartphone, mobile, phone, iphone, apple, 256gb"),
    3: dict(specs="24.2MP APS-C CMOS, 45-point all cross-type AF, Dual Pixel CMOS AF, 1080p60 video, Wi-Fi/NFC, 7 fps burst",
            use_cases="hobby photography, portraits, travel, beginner-to-enthusiast DSLR",
            problems="phone photos lack depth and zoom, want interchangeable lenses",
            hints="dslr, camera, canon, photography, lenses"),
    4: dict(specs="4K HDR output, 1TB storage, boosted frame rates, DualShock 4 controller included",
            use_cases="home gaming, 4K entertainment, streaming apps, family play",
            problems="want console gaming on a 4K TV, need a home entertainment hub",
            hints="console, playstation, ps4, gaming, sony, games"),
    5: dict(specs="LIGHTSYNC RGB, 8,000 DPI sensor, 6 programmable buttons, wired USB",
            use_cases="PC gaming, FPS games, productivity shortcuts",
            problems="imprecise aiming, laggy mouse, need programmable buttons",
            hints="mouse, gaming mouse, logitech, pc, rgb, cheap"),
    6: dict(specs="Smart speaker with Alexa, improved sound, 4 far-field mics, Bluetooth, smart-home control",
            use_cases="smart home control, timers, music, voice assistant in a small room",
            problems="controlling lights and plugs by voice, want an affordable smart assistant",
            hints="alexa, echo, smart speaker, smart home, voice assistant, amazon, budget gift"),
    27: dict(specs="Over-ear, adaptive noise cancelling, 40-hour battery, Bluetooth 5.3 multipoint, USB-C fast charge",
             use_cases="flights, office focus, long listening sessions, travel",
             problems="noisy environment, battery dying on long trips, distraction while working",
             hints="headphones, over-ear, noise cancelling, anc, travel, audio"),
    28: dict(specs="Always-on AMOLED display, heart-rate and SpO2 tracking, built-in GPS, 7-day battery, 5ATM water resistance",
             use_cases="running, fitness tracking, sleep tracking, notifications on the wrist",
             problems="tracking heart rate while running, charging a watch every day, missing notifications",
             hints="smartwatch, watch, fitness, gps, heart rate, wearable, running"),
    29: dict(specs="75% layout, hot-swappable tactile switches, RGB backlight, Bluetooth + USB-C wired, Mac/Windows keycaps",
             use_cases="typing, programming, gaming, multi-device desk setup",
             problems="mushy laptop keyboard, want to customize switches, switching between Mac and PC",
             hints="keyboard, mechanical, keychron, typing, coding, rgb, desk setup"),
    30: dict(specs="4K/30fps 3-axis gimbal camera, 30-minute flight time, obstacle avoidance, foldable, return-to-home GPS",
             use_cases="aerial photography, travel videos, real estate shots, content creation",
             problems="want aerial shots, need stable footage from the air, beginner-friendly safe flying",
             hints="drone, aerial, 4k, camera drone, flying, video, travel"),
    31: dict(specs="360-degree sound, IPX7 waterproof, 20-hour battery, Bluetooth 5.3, stereo pairing",
             use_cases="beach, pool parties, camping, shower music, outdoor trips",
             problems="speaker getting wet, short battery life outdoors, weak bass from a phone speaker",
             hints="speaker, bluetooth speaker, portable, waterproof, party, outdoor, gift"),
    32: dict(specs="11-inch 120Hz display, quad speakers, stylus support, 128GB storage, all-day battery",
             use_cases="note-taking, streaming video, reading, light drawing, students",
             problems="laptop too heavy for notes, want a big screen for media, handwritten notes",
             hints="tablet, nova, stylus, notes, student, streaming, 120hz"),
    33: dict(specs="Standalone (no PC needed), high-resolution lenses, inside-out hand tracking, 128GB, Wi-Fi 6",
             use_cases="VR gaming, fitness games, virtual travel, immersive media",
             problems="want VR without a gaming PC, active gaming or exercise at home",
             hints="vr, virtual reality, headset, gaming, immersive"),
}

POLICY = ("Free 48-hour shipping on orders over $50, a 2-year warranty on every product, "
          "and 30-day no-questions-asked returns.")
