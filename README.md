# GateFlow – Interactive Digital Logic Gate Simulator

## Project Description
**GateFlow** is an interactive, browser-based digital logic gate and circuit simulator built with **HTML5**, **CSS3**, and **vanilla JavaScript**. It provides a visual workspace where users can place binary input switches (`0` / `1`), fundamental logic gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`), and output LEDs, connect them with curved SVG wires, and observe real-time HIGH/LOW signal propagation. It also automatically generates a live Truth Table for the active circuit and supports saving and reloading circuits in the browser via `localStorage`.

---

## Features
- **Component Palette:** Add `Input Switch`, `Output LED`, and logic gates (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`) to the canvas with one click.
- **Drag-and-Drop Workspace:** Reposition components freely across the circuit grid while connected wires update in real time.
- **Interactive SVG Wiring:** Click an output pin and connect it to an input pin with smooth Bezier wires; click any wire (or wired input pin) to disconnect, or press `Esc` to cancel wiring.
- **Real-Time Signal Simulation:** Toggle input switches (`0` ↔ `1`) to see wires, pins, gate outputs, and LEDs glow green when HIGH (`1`).
- **Auto-Generated Live Truth Table:** Automatically evaluates all binary combinations for the current inputs (up to 5 inputs), displays the full truth table, and highlights the active row.
- **Built-in Circuit Presets:** Load ready-made examples from the top dropdown:
  - *Basic AND Gate*
  - *Half Adder (Sum & Carry)*
  - *XOR using NAND Gates*
- **Local Save & Load:** Persist custom circuits in browser `localStorage` and reload them anytime.
- **Gate Quick Reference:** Built-in summary table showing the rule for each logic gate.

---

## Technologies Used
- **HTML5:** Semantic structure (`index.html`), component palette, and SVG wire layer (`#wireLayer`).
- **CSS3:** Dark engineering UI (`styles.css`) using CSS Grid, Flexbox, custom properties, and glowing HIGH/LOW signal transitions.
- **JavaScript (ES6+):** Circuit state management (`script.js`), iterative boolean signal propagation, SVG Bezier path rendering, Truth Table generation, DOM manipulation, and `localStorage` persistence.

---

## Project Structure
```text
gateflow/
├── index.html   # Page layout, component palette, SVG canvas, and truth table container
├── styles.css   # Grid/Flexbox layout, dark theme, and active HIGH/LOW signal styling
├── script.js    # Simulation engine, wiring, truth table generator, presets, and storage
└── README.md    # Project documentation
```

---

## How to Run the Project
No backend server, database, or build tools are required.

1. **Clone or download** this repository:
   ```bash
   git clone https://github.com/upashnastha27-coder/GATEFLOW-app.git
   ```
2. Open the project folder (`GATEFLOW-app`).
3. Double-click **`index.html`** (or right-click → *Open with* → Chrome / Edge / Firefox).
4. Start toggling the **Input A / B** switches, load a circuit from the **Presets** menu, or build your own circuit!
