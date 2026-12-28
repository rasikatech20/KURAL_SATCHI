<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0F766E,50:0EA5E9,100:7C3AED&height=160&section=header" width="100%" alt="" />

# 🩺 மெய்Care

### Turns ICU counselling conversations into reports that the family verifies, in the exact words that were spoken.

![React Native](https://img.shields.io/badge/React_Native-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Expo](https://img.shields.io/badge/Expo_SDK_58-000020?style=for-the-badge&logo=expo&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-1F8A5B?style=for-the-badge&logo=supabase&logoColor=white)
![Deepgram](https://img.shields.io/badge/Deepgram-7C3AED?style=for-the-badge)
![Gemini](https://img.shields.io/badge/Google_Gemini-4285F4?style=for-the-badge)

**[Problem](#problem-statement) • [Solution](#our-solution) • [Tech Stack](#tech-stack) • [Novelty](#novelty-features) • [Setup](#getting-started)**

</div>

> [!WARNING]
> Student hackathon prototype. Not a certified medical device and not reviewed for legal or clinical use. Please use made-up patient data only.

---

## Problem Statement

In an ICU, doctors explain a patient's condition, risks and treatment to the family by speaking to them. Usually these conversations are often not properly noted and it becomes tedious to maintain those manually written documents.

| | Who | What goes wrong |
| :---: | --- | --- |
| 👨‍👩‍👧 | **Families** | Under stress, they may not remember or understand everything that was said |
| 🧑‍⚕️ | **Doctors** | They may have no reliable proof of what they explained if there is a dispute |
| 📝 | **Handwritten notes** | Brief, written afterwards, and rarely confirmed by the family |
| 🚨 | **Medico-legal cases** | Injuries and police intimation must be documented under time pressure |

---

## Our Solution

மெய்Care records the counselling conversation, organises it into a structured report, and lets the patient's caretaker confirm it with a private PIN. **Once verified, the report is locked permanently.**

```mermaid
flowchart LR
    A["🎙️ Record"] --> B["💬 Speech to text"]
    B --> C["👥 Identify speakers"]
    C --> D["📄 Draft report"]
    D --> E["🧑‍⚕️ Doctor finalises"]
    E --> F["🔑 Caretaker PIN"]
    F --> G["🔒 Locked report"]

    style A fill:#0EA5E9,stroke:#0369A1,color:#fff
    style B fill:#7C3AED,stroke:#5B21B6,color:#fff
    style C fill:#7C3AED,stroke:#5B21B6,color:#fff
    style D fill:#D97706,stroke:#92400E,color:#fff
    style E fill:#0F766E,stroke:#134E4A,color:#fff
    style F fill:#DB2777,stroke:#9D174D,color:#fff
    style G fill:#15803D,stroke:#14532D,color:#fff
```

---

## Tech Stack

| | Part | Technology |
| :---: | --- | --- |
| 📱 | Mobile app | React Native, Expo SDK 58, TypeScript, Expo Router |
| ⚙️ | Backend | Python 3.12, FastAPI |
| 🗄️ | Database, login, storage, live updates | Supabase (PostgreSQL, Row Level Security, Realtime) |
| 🎙️ | Speech to text and speaker separation | Deepgram |
| 🧠 | Line sorting and template suggestions | Google Gemini |
| 🔐 | PIN and report security | scrypt, SHA-256 |

---

## Novelty Features

> [!IMPORTANT]
> **The AI never writes the report.** Gemini only decides which spoken line belongs under which heading. The backend copies the original words, so the AI cannot add made-up statements.

| | Feature | Why it matters |
| :---: | --- | --- |
| 👨‍👩‍👧 | **Family-verified reports** | The caretaker confirms with their own 4-digit PIN, so it is not only the doctor's version |
| ✍️ | **Spoken words cannot be rewritten** | Doctors edit by choosing transcript lines. The only typed part is the labelled Doctor's note |
| 🔒 | **Locked and tamper-evident** | The database blocks changes to a finalised report's content, and each verification is logged with the report's unique fingerprint (hash) |
| 🧍 | **Injury body map** | Doctors tap one of 48 body zones, and the app builds the description from fixed wording, without AI |
| 🚨 | **Emergency MLC support** | Quick triage, even for unidentified patients, with an internal police intimation tracker. The app does not contact the police |
| 🤝 | **Sharing by permission, not by copy** | Another doctor gets read-only access after accepting, and every opening is logged |

---

## Other Features

- 📁 Patient folders with caretakers, location (emergency, ICU, ward, recovery room) and discharge status
- ⭐ Template suggestions, a Top 5 list and favourites
- 🧩 Custom templates that doctors can create and publish
- 🔔 Live badge for new share requests while the app is open

---

## Privacy and Security

- 🗑️ **Temporary recordings:** the audio and its working transcript are deleted once the report is generated. Recordings with no report are cleaned up after 24 hours, the next time the backend handles a request. The report itself keeps the conversation text.
- 🔑 **PIN protection:** PINs are stored only in hashed form, using a server-side secret. Five wrong tries cause a 15-minute lockout.
- 🛡️ **Access control:** database rules limit doctors to their own records. Shared reports are opened through a function that checks permission.

---

## Project Structure

```
KURAL_SAATCHI/
├── backend/            FastAPI server: transcription, reports, PINs
│   ├── main.py         API endpoints
│   ├── transcribe.py   Deepgram
│   ├── llm.py          Gemini
│   └── pins.py         PIN hashing
└── mobile/             Expo app
    ├── src/app/        Screens
    ├── src/components/ Shared UI
    ├── lib/            Data access and helpers
    └── supabase/       SQL scripts
```

---

## Getting Started

You need Node.js, Python 3.12, a Supabase project, and API keys for Deepgram and Gemini. Run the commands from the `KURAL_SAATCHI` folder. **Click each step to open it.**

<details>
<summary><b>🗄️ Step 1: Database</b></summary>

<br>

> [!NOTE]
> The SQL for some base tables (such as `doctors`, `caretakers`, `recordings`, `transcripts`, `templates` and `reports`) and for the storage buckets is not all in this repository yet. A brand-new Supabase project needs those created first.

With the base tables in place, run these files from `mobile/supabase/` in the Supabase SQL Editor, in this order:

1. `patients.sql`
2. `patient_location.sql`
3. `report_editing.sql`
4. `mlc_cases.sql`
5. `mlc_injuries.sql`
6. `report_sharing.sql`

Profile photo and login redirect setup is described in `mobile/README.md`.

</details>

<details>
<summary><b>⚙️ Step 2: Backend</b></summary>

<br>

Create `backend/.env`:

```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
DEEPGRAM_API_KEY=
DEEPGRAM_MODEL=nova-3
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
PIN_PEPPER=
```

`PIN_PEPPER` is a long random secret. Keep it the same, because changing it makes existing PINs stop working.

On Windows PowerShell:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

</details>

<details>
<summary><b>📱 Step 3: Mobile app</b></summary>

<br>

Create `mobile/.env`:

```env
EXPO_PUBLIC_SUPABASE_URL=
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_IP:8000
```

Then, in a second terminal:

```powershell
cd mobile
npm install
npx expo start
```

The phone and computer must be on the same Wi-Fi.

</details>

> [!CAUTION]
> Never put secret keys in the mobile app, and never commit `.env` files.

---

## Current Limitations

- Transcription is set to English only.
- Doctor identities are self-declared and not checked against a medical register.
- There are no push notifications for share requests.
- Access to a shared report cannot be withdrawn after it is accepted.
- Injury categories and wording still need review by a forensic doctor.

## Future Scope

- 🗣️ Tamil and other Indian language support
- ✅ Doctor identity verification
- 🔔 Push notifications
- ⚠️ Alert when an important topic was missed during counselling

<div align="center">

**Built with ❤️ for doctors and families**

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:7C3AED,50:0EA5E9,100:0F766E&height=100&section=footer" width="100%" alt="" />

</div>
