<p align="center">
  <img src="Gemini_Pin_Navigator_Logo.png" alt="Gemini Pin Navigator Logo" width="250">
</p>

# 📍 Gemini Pin Navigator

A powerful Tampermonkey userscript that adds a much-needed pinning system to Google Gemini. Never lose track of important messages in long conversations again!

### 💡 The Story Behind It
As an Electrical Engineering (EE) student, I spend a lot of time doing deep research and reading long technical threads on Gemini. I desperately needed a way to bookmark specific messages and navigate through them easily, but I couldn't find any extension that did this. So, I decided to build it myself! 

This project was developed with the coding assistance of **Claude** and **Gemini**, proving how AI can help us build the tools we need but cannot find.

## ✨ Features
* **Pin Current Viewport:** Bookmark exactly what you are looking at.
* **Spatial Sorting:** Pins are automatically sorted by their physical order in the chat.
* **Deep Sync & Rescue:** A sync button that climbs the chat history and re-links your saved pins after a page refresh, matching them by message text first and position second.
* **Home Button:** Instantly jump to the bottom of the conversation.
* **Floating PIN Button:** Sits in the bottom-right corner, so Gemini UI updates can't break it.
* **14 Colors & 40-Character Labels:** Readable pin tiles with automatic text contrast.
* **Bypasses Trusted Types:** Securely built to bypass Gemini's strict DOM injection rules.

## 🚀 How to Install
1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension for your browser.
2. **[CLICK HERE TO INSTALL THE SCRIPT](https://github.com/IlkerGuness/gemini-pin-navigator/raw/refs/heads/main/gemini-pin-navigator.user.js)**
3. Open or refresh Google Gemini, and enjoy the new pin sidebar!

---

## 🛠️ How to Use


https://github.com/user-attachments/assets/d75b1de1-5845-4b12-93bc-c6d185a41519


1. **Locate your target:** Scroll to the Gemini response you want to bookmark.
2. **Drop the Pin:** Click the floating **"📍 PIN"** button in the bottom-right corner.
3. **Customize:** Pick a color and give it a label (up to 40 characters).
4. **Teleport:** Click any pin in the right sidebar to jump back to that message!
5. **Jump to Bottom:** Use the **"▼ BOTTOM"** button to return to the current chat.

### ⟳ The "Sync Pins" Feature (After Page Refresh)
Gemini deletes old messages from memory when you refresh. If your pins stop working:
* Click **"⟳ SYNC PINS"** in the sidebar.
* The script will "climb" your history to find and re-activate your saved pins.

> **Note:** Since v6.1 the sync matches pins by the text of the pinned response, so it is much more reliable than before. Pins created with older versions don't have this text saved, so they fall back to position matching. If an old pin keeps landing in the wrong place, delete it and pin it again.

## 🙌 Contributors
* **[@VCoder18](https://github.com/VCoder18)**: v6.1 floating PIN button, the rewritten text-based sync, and the full UI redesign (14 colors, 40-character labels). Thank you!
