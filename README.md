# 🐆 BLACK PANTHER
### CLS 63 AMG — 3D Driving Simulator

<p align="center">
  <strong>A Cinematic 3D Driving Experience</strong><br>
  Built for speed, precision, and the passion of Mercedes-Benz engineering.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/PROJECT-BLACK%20PANTHER-111111?style=for-the-badge&logo=github&logoColor=white" alt="Project">
  <img src="https://img.shields.io/badge/ENGINE-BABYLON.JS-EA4C89?style=for-the-badge" alt="Babylon.js">
  <img src="https://img.shields.io/badge/PLATFORM-WEB-2563EB?style=for-the-badge" alt="Web">
  <img src="https://img.shields.io/badge/VERSION-0.2.0-16A34A?style=for-the-badge" alt="Version">
</p>

---

## ⚡ Overview

**BLACK PANTHER** is a browser-based 3D driving simulator featuring the iconic Mercedes-Benz CLS 63 AMG.

Designed around an immersive driving environment, the project combines real-time 3D rendering, vehicle dynamics, responsive driving controls, dynamic camera systems, and procedurally generated audio.

The goal is to create an engaging automotive simulation experience with a dedicated focus on the CLS 63 AMG.

> **Built around one machine. Driven by pure passion.**

---

## 🏎️ Core Features

| Feature | Description |
|---|---|
| 🚘 CLS 63 AMG | Detailed third-party 3D vehicle model |
| 🌍 3D Environment | Procedurally generated driving environment |
| 🛣️ Driving Road | Textured road, lane markings, curbs and guard rails |
| ⚙️ Vehicle Physics | Acceleration, braking, steering, reverse and grip simulation |
| 🎥 Camera System | Chase, cockpit and free-fly camera modes |
| 🔊 Dynamic Audio | Procedurally synthesized engine and environmental sounds |
| 💡 Lighting | Sky, sunlight, ambient lighting and fog |
| 🎮 Keyboard Controls | Responsive driving and camera input |
| 📊 Dashboard | Speed, RPM, gear and driving indicators |
| 🔄 Vehicle Reset | Reset vehicle position and driving state |

---

## 🖥️ Technology Stack

| Technology | Purpose |
|---|---|
| JavaScript ES Modules | Application architecture |
| Babylon.js | 3D rendering engine |
| WebGL | Browser graphics rendering |
| HTML5 | Application structure |
| CSS3 | Interface and visual styling |
| GLB / glTF | 3D vehicle asset integration |
| Web Audio API | Procedural sound generation |
| Node.js | Automated testing |
| Python | Local development server |

---

## 📸 Screenshots

<p align="center">
  <strong>BLACK PANTHER — IN-GAME VISUALS</strong>
</p>

> Replace the following placeholders with genuine screenshots captured from the game.

| Chase Camera | Cockpit View |
|---|---|
| Screenshot coming soon | Screenshot coming soon |

| Free Camera | Driving Environment |
|---|---|
| Screenshot coming soon | Screenshot coming soon |

---

## 🎮 Controls

| Key | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / Reverse |
| `A` / `←` | Steer Left |
| `D` / `→` | Steer Right |
| `SPACE` | Handbrake |
| `C` | Switch Driving Camera |
| `F` | Free Camera |
| `R` | Reset |
| `M` | Mute / Unmute |
| `ESC` / `P` | Pause / Resume |

### Free Camera

| Key / Input | Action |
|---|---|
| `W A S D` | Camera Movement |
| `Q / E` | Move Down / Up |
| `SHIFT` | Increase Movement Speed |
| Mouse | Look Around |
| Mouse Wheel | Zoom |

---

## 🏗️ Project Architecture

The project follows a modular JavaScript architecture.

```text
BLACK-PANTHER/
│
├── index.html
├── package.json
├── README.md
├── CREDITS.md
│
├── css/
│   └── style.css
│
├── js/
│   ├── main.js
│   ├── config.js
│   ├── scene.js
│   ├── road.js
│   ├── physics.js
│   ├── car.js
│   ├── carGeometry.js
│   ├── carModel.js
│   ├── controls.js
│   ├── driveCamera.js
│   ├── camera.js
│   ├── audio.js
│   └── ui.js
│
├── assets/
│   ├── cars/
│   ├── references/
│   └── sounds/
│
└── tests/
    ├── run.mjs
    ├── browser/
    └── glb/
```

### System Flow

```mermaid
flowchart TD
    A["index.html"] --> B["main.js"]
    B --> C["Scene & Environment"]
    B --> D["Vehicle System"]
    B --> E["Physics Engine"]
    B --> F["Controls"]
    B --> G["Camera System"]
    B --> H["Audio System"]
    B --> I["Dashboard & UI"]
    D --> J["CLS 63 AMG GLB"]
    D --> K["Procedural Fallback"]
    C --> L["Road & World Generation"]
```

---

## 🚀 Installation & Launch

### Requirements

- Python 3
- Modern WebGL-compatible browser
- Internet connection for Babylon.js CDN dependencies

### 1. Download the project

```bash
git clone YOUR_REPOSITORY_URL
```

### 2. Open the project directory

```bash
cd DrivingGame_glb
```

### 3. Start the local server

```bash
python3 -m http.server 8000
```

### 4. Launch the simulator

Open:

```text
http://localhost:8000
```

Click **START** and enjoy the drive.

---

## 🧪 Testing

The project includes automated tests for vehicle physics, procedural geometry, and GLB model integration.

Run:

```bash
npm test
```

Browser automation tests are also included, with separate Playwright and Chromium prerequisites.

---

## 📦 Assets & Credits

The project integrates third-party 3D assets.

**Active Vehicle Model**

- Title: Mersedes CLS 63 | www.vecarz.com
- Creator: Nic
- Source: Sketchfab
- License: CC BY-SA 4.0

**Additional Model**

- Title: mersedes cls63
- Creator: DZST ALG STREET
- License: CC BY 4.0
- Runtime status: Not used by the active vehicle loader.

All third-party assets remain subject to their respective licenses.

See [CREDITS.md](CREDITS.md) and [docs/ASSET_LICENSES.md](docs/ASSET_LICENSES.md).

---

## 📚 Documentation

| Document | Description |
|---|---|
| [Technical Overview](docs/TECHNICAL_OVERVIEW.md) | Architecture and technical implementation |
| [Project Structure](docs/PROJECT_STRUCTURE.md) | Directory and source-file guide |
| [Controls](docs/CONTROLS.md) | Complete control reference |
| [Installation](docs/INSTALLATION.md) | Setup and launch instructions |
| [Gameplay Features](docs/GAMEPLAY_FEATURES.md) | Implemented gameplay systems |
| [Asset Licenses](docs/ASSET_LICENSES.md) | Third-party asset licensing |
| [Development](docs/DEVELOPMENT.md) | Developer guide |
| [Credits](CREDITS.md) | Creators and acknowledgements |

---

## 🛠️ Development Roadmap

Potential future improvements:

- [ ] Expanded driving environments
- [ ] Additional vehicle models
- [ ] Improved environmental details
- [ ] Extended camera options
- [ ] Enhanced driving simulation
- [ ] Additional gameplay experiences
- [ ] Expanded browser compatibility testing

*These items are proposed future directions, not currently implemented features.*

---

## 📜 License

The overall project source-code license has not yet been established.

Third-party models retain their individual licenses, including CC BY-SA 4.0 and CC BY 4.0.

Redistribution and licensing permissions must be confirmed before public release.

---

## 🐆 BLACK PANTHER

<p align="center">
  <strong>ONE CAR. ONE ROAD. NO LIMITS.</strong>
  <br><br>
  <em>Mercedes-Benz CLS 63 AMG — Driving Beyond Ordinary.</em>
</p>

<p align="center">
  Made with passion for automotive simulation.
</p>
