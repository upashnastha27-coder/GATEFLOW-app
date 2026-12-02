/* ==========================================================================
   GateFlow – Interactive Digital Logic Gate Simulator
   Handles circuit state, drag-and-drop nodes, SVG wiring, boolean logic
   evaluation, live truth table generation, presets, and localStorage.
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEY = "gateflow_saved_circuit_v1";

  // Gate definitions: number of input pins and boolean evaluation function
  const GATE_CONFIG = {
    INPUT: { inputs: 0, outputs: 1, symbol: "IN" },
    OUTPUT: { inputs: 1, outputs: 0, symbol: "OUT" },
    AND: { inputs: 2, outputs: 1, symbol: "A · B", eval: (a, b) => (a && b ? 1 : 0) },
    OR: { inputs: 2, outputs: 1, symbol: "A + B", eval: (a, b) => (a || b ? 1 : 0) },
    NOT: { inputs: 1, outputs: 1, symbol: "A′", eval: (a) => (a ? 0 : 1) },
    NAND: { inputs: 2, outputs: 1, symbol: "(A · B)′", eval: (a, b) => (!(a && b) ? 1 : 0) },
    NOR: { inputs: 2, outputs: 1, symbol: "(A + B)′", eval: (a, b) => (!(a || b) ? 1 : 0) },
    XOR: { inputs: 2, outputs: 1, symbol: "A ⊕ B", eval: (a, b) => (a !== b ? 1 : 0) }
  };

  // Core application state
  const state = {
    nodes: [],       // { id, type, label, x, y, value, inputValues: [] }
    wires: [],       // { id, fromNodeId, toNodeId, toPinIndex }
    nextId: 1,
    inputCount: 0,
    outputCount: 0,
    pendingWireFrom: null, // { nodeId, pinEl }
    dragging: null         // { nodeId, offsetX, offsetY }
  };

  // DOM References
  const workspaceEl = document.getElementById("workspace");
  const wireLayerEl = document.getElementById("wireLayer");
  const statusEl = document.getElementById("statusMessage");
  const statsEl = document.getElementById("circuitStats");
  const truthTableContainer = document.getElementById("truthTableContainer");
  const presetSelect = document.getElementById("presetSelect");

  // ---------- Initialization ----------
  function init() {
    bindPaletteButtons();
    bindToolbarButtons();
    bindWorkspaceEvents();
    loadPreset("basic-and");
    // Re-measure pin positions after the initial browser layout paint
    requestAnimationFrame(renderWires);
  }

  function bindPaletteButtons() {
    document.querySelectorAll(".palette-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const type = btn.dataset.type;
        const rect = workspaceEl.getBoundingClientRect();
        // Stagger newly added nodes slightly so they do not stack exactly
        const offset = (state.nodes.length % 6) * 24;
        const x = Math.max(30, Math.round(rect.width * 0.35 + offset));
        const y = Math.max(30, Math.round(rect.height * 0.25 + offset));
        addNode(type, x, y);
        setStatus(`Added ${type} component.`);
      });
    });
  }

  function bindToolbarButtons() {
    presetSelect.addEventListener("change", (e) => {
      if (e.target.value) {
        loadPreset(e.target.value);
        e.target.value = "";
      }
    });

    document.getElementById("saveBtn").addEventListener("click", saveToLocalStorage);
    document.getElementById("loadBtn").addEventListener("click", loadFromLocalStorage);
    document.getElementById("clearBtn").addEventListener("click", () => {
      clearCircuit();
      setStatus("Workspace cleared.");
    });
  }

  function bindWorkspaceEvents() {
    // Handle dragging nodes & previewing wires
    window.addEventListener("mousemove", (e) => {
      if (state.dragging) {
        const wsRect = workspaceEl.getBoundingClientRect();
        const node = findNode(state.dragging.nodeId);
        if (!node) return;

        const maxX = Math.max(0, wsRect.width - 140);
        const maxY = Math.max(0, wsRect.height - 90);
        node.x = clamp(e.clientX - wsRect.left - state.dragging.offsetX, 8, maxX);
        node.y = clamp(e.clientY - wsRect.top - state.dragging.offsetY, 8, maxY);

        const card = workspaceEl.querySelector(`.node-card[data-id="${node.id}"]`);
        if (card) {
          card.style.left = `${node.x}px`;
          card.style.top = `${node.y}px`;
        }
        renderWires();
      } else if (state.pendingWireFrom) {
        drawPreviewWire(e.clientX, e.clientY);
      }
    });

    window.addEventListener("mouseup", () => {
      state.dragging = null;
    });

    // Click empty workspace or press Escape to cancel pending wire
    workspaceEl.addEventListener("click", (e) => {
      if (e.target === workspaceEl && state.pendingWireFrom) {
        cancelPendingWire();
        setStatus("Wire connection cancelled.");
      }
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && state.pendingWireFrom) {
        cancelPendingWire();
        setStatus("Wire connection cancelled.");
      }
    });

    window.addEventListener("resize", renderWires);
  }

  // ---------- Node & Wire Management ----------
  function addNode(type, x, y, customLabel = null, initialValue = 0, forcedId = null) {
    const config = GATE_CONFIG[type];
    if (!config) return null;

    const id = forcedId !== null ? forcedId : state.nextId++;
    if (forcedId !== null && forcedId >= state.nextId) {
      state.nextId = forcedId + 1;
    }

    let label = customLabel;
    if (!label) {
      if (type === "INPUT") {
        label = nextAvailableInputLabel();
      } else if (type === "OUTPUT") {
        label = nextAvailableOutputLabel();
      } else {
        label = type;
      }
    }

    const node = {
      id,
      type,
      label,
      x,
      y,
      value: type === "INPUT" ? initialValue : 0,
      inputValues: new Array(config.inputs).fill(0)
    };

    state.nodes.push(node);
    refreshAll();
    return node;
  }

  function removeNode(nodeId) {
    if (state.pendingWireFrom && state.pendingWireFrom.nodeId === nodeId) {
      cancelPendingWire();
    }
    state.nodes = state.nodes.filter((n) => n.id !== nodeId);
    state.wires = state.wires.filter((w) => w.fromNodeId !== nodeId && w.toNodeId !== nodeId);
    refreshAll();
    setStatus("Removed component and connected wires.");
  }

  function addWire(fromNodeId, toNodeId, toPinIndex) {
    if (fromNodeId === toNodeId) {
      setStatus("Cannot connect a component to itself.");
      return;
    }

    // Replace existing wire on that specific input pin so each input pin has 1 source
    state.wires = state.wires.filter(
      (w) => !(w.toNodeId === toNodeId && w.toPinIndex === toPinIndex)
    );

    state.wires.push({
      id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fromNodeId,
      toNodeId,
      toPinIndex
    });

    refreshAll();
    setStatus("Wire connected.");
  }

  function removeWire(wireId) {
    state.wires = state.wires.filter((w) => w.id !== wireId);
    refreshAll();
    setStatus("Wire removed.");
  }

  function cancelPendingWire() {
    state.pendingWireFrom = null;
    document.querySelectorAll(".pin-selected").forEach((el) => el.classList.remove("pin-selected"));
    const preview = wireLayerEl.querySelector(".wire-preview");
    if (preview) preview.remove();
  }

  // ---------- Circuit Signal Evaluation ----------
  function evaluateCircuit() {
    // Iterative relaxation safely handles arbitrary gate depth and prevents infinite loops
    const maxPasses = state.nodes.length + 2;

    for (let pass = 0; pass < maxPasses; pass++) {
      let changed = false;

      for (const node of state.nodes) {
        if (node.type === "INPUT") continue;

        const config = GATE_CONFIG[node.type];
        const nextInputs = new Array(config.inputs).fill(0);

        for (let pinIdx = 0; pinIdx < config.inputs; pinIdx++) {
          const wire = state.wires.find(
            (w) => w.toNodeId === node.id && w.toPinIndex === pinIdx
          );
          if (wire) {
            const source = findNode(wire.fromNodeId);
            nextInputs[pinIdx] = source ? source.value : 0;
          }
        }

        const nextValue =
          node.type === "OUTPUT"
            ? nextInputs[0]
            : config.eval(...nextInputs);

        if (
          nextValue !== node.value ||
          nextInputs.some((v, idx) => v !== node.inputValues[idx])
        ) {
          node.inputValues = nextInputs;
          node.value = nextValue;
          changed = true;
        }
      }

      if (!changed) break;
    }
  }

  // ---------- Rendering ----------
  function refreshAll() {
    evaluateCircuit();
    renderNodes();
    renderWires();
    renderTruthTable();
    updateStats();
  }

  function renderNodes() {
    // Remove existing node cards while keeping the SVG wireLayer intact
    workspaceEl.querySelectorAll(".node-card").forEach((el) => el.remove());

    for (const node of state.nodes) {
      const config = GATE_CONFIG[node.type];
      const card = document.createElement("div");
      card.className = `node-card${node.value ? " high-state" : ""}`;
      card.dataset.id = node.id;
      card.style.left = `${node.x}px`;
      card.style.top = `${node.y}px`;

      // Card Header
      const header = document.createElement("div");
      header.className = "node-header";

      const title = document.createElement("span");
      title.className = "node-title";
      title.textContent =
        node.type === "INPUT" || node.type === "OUTPUT"
          ? `${node.type} (${node.label})`
          : node.type;

      const deleteBtn = document.createElement("button");
      deleteBtn.className = "node-delete";
      deleteBtn.type = "button";
      deleteBtn.title = "Delete component";
      deleteBtn.textContent = "×";
      deleteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeNode(node.id);
      });

      header.append(title, deleteBtn);

      // Card Body
      const body = document.createElement("div");
      body.className = "node-body";

      // Input Pins (Left)
      const inCol = document.createElement("div");
      inCol.className = "pins-col inputs";
      for (let i = 0; i < config.inputs; i++) {
        const pin = document.createElement("div");
        pin.className = `pin input-pin${node.inputValues[i] ? " pin-high" : ""}`;
        pin.dataset.nodeId = node.id;
        pin.dataset.pinIndex = i;
        pin.title = "Input Pin (click to connect or disconnect)";

        pin.addEventListener("click", (e) => {
          e.stopPropagation();
          if (state.pendingWireFrom) {
            addWire(state.pendingWireFrom.nodeId, node.id, i);
            cancelPendingWire();
          } else {
            // Clicking an already wired input pin disconnects it
            const existing = state.wires.find(
              (w) => w.toNodeId === node.id && w.toPinIndex === i
            );
            if (existing) {
              removeWire(existing.id);
            } else {
              setStatus("Click an Output pin (blue) first to start a wire.");
            }
          }
        });

        inCol.appendChild(pin);
      }

      // Center Content
      const center = document.createElement("div");
      center.className = "node-center";

      if (node.type === "INPUT") {
        const toggleBtn = document.createElement("button");
        toggleBtn.type = "button";
        toggleBtn.className = `toggle-btn${node.value ? " on" : ""}`;
        toggleBtn.textContent = node.value ? "1" : "0";
        toggleBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          node.value = node.value ? 0 : 1;
          refreshAll();
          setStatus(`Toggled Input ${node.label} to ${node.value}.`);
        });
        center.appendChild(toggleBtn);
      } else if (node.type === "OUTPUT") {
        const led = document.createElement("div");
        led.className = `led-bulb${node.value ? " on" : ""}`;
        led.textContent = node.value ? "1" : "0";
        center.appendChild(led);
      } else {
        const symbol = document.createElement("span");
        symbol.className = "gate-symbol";
        symbol.textContent = config.symbol;

        const pill = document.createElement("span");
        pill.className = `state-pill${node.value ? " high" : ""}`;
        pill.textContent = `OUT: ${node.value}`;

        center.append(symbol, pill);
      }

      // Output Pin (Right)
      const outCol = document.createElement("div");
      outCol.className = "pins-col outputs";
      if (config.outputs > 0) {
        const outPin = document.createElement("div");
        outPin.className = `pin output-pin${node.value ? " pin-high" : ""}`;
        outPin.dataset.nodeId = node.id;
        outPin.title = "Output Pin (click to start wire)";

        outPin.addEventListener("click", (e) => {
          e.stopPropagation();
          cancelPendingWire();
          state.pendingWireFrom = { nodeId: node.id, pinEl: outPin };
          outPin.classList.add("pin-selected");
          setStatus("Now click an orange Input pin on another component.");
        });

        outCol.appendChild(outPin);
      }

      body.append(inCol, center, outCol);
      card.append(header, body);

      // Drag initiation (ignore clicks on buttons or pins)
      card.addEventListener("mousedown", (e) => {
        if (e.target.closest("button") || e.target.classList.contains("pin")) return;
        const cardRect = card.getBoundingClientRect();
        state.dragging = {
          nodeId: node.id,
          offsetX: e.clientX - cardRect.left,
          offsetY: e.clientY - cardRect.top
        };
      });

      workspaceEl.appendChild(card);
    }
  }

  function renderWires() {
    wireLayerEl.innerHTML = "";
    const wsRect = workspaceEl.getBoundingClientRect();

    for (const wire of state.wires) {
      const fromPin = workspaceEl.querySelector(
        `.node-card[data-id="${wire.fromNodeId}"] .output-pin`
      );
      const toPin = workspaceEl.querySelector(
        `.node-card[data-id="${wire.toNodeId}"] .input-pin[data-pin-index="${wire.toPinIndex}"]`
      );

      if (!fromPin || !toPin) continue;

      const p1 = getPinCenter(fromPin, wsRect);
      const p2 = getPinCenter(toPin, wsRect);
      const d = buildBezierPath(p1.x, p1.y, p2.x, p2.y);

      const sourceNode = findNode(wire.fromNodeId);
      const isHigh = sourceNode && sourceNode.value === 1;

      // Invisible thicker stroke makes clicking a wire to delete it effortless
      const hitPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      hitPath.setAttribute("d", d);
      hitPath.setAttribute("class", "wire-hit");
      hitPath.addEventListener("click", (e) => {
        e.stopPropagation();
        removeWire(wire.id);
      });

      const visiblePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      visiblePath.setAttribute("d", d);
      visiblePath.setAttribute("class", `wire-path${isHigh ? " high" : ""}`);

      wireLayerEl.append(hitPath, visiblePath);
    }
  }

  function drawPreviewWire(mouseX, mouseY) {
    if (!state.pendingWireFrom) return;
    const old = wireLayerEl.querySelector(".wire-preview");
    if (old) old.remove();

    const wsRect = workspaceEl.getBoundingClientRect();
    const p1 = getPinCenter(state.pendingWireFrom.pinEl, wsRect);
    const p2 = { x: mouseX - wsRect.left, y: mouseY - wsRect.top };

    const preview = document.createElementNS("http://www.w3.org/2000/svg", "path");
    preview.setAttribute("d", buildBezierPath(p1.x, p1.y, p2.x, p2.y));
    preview.setAttribute("class", "wire-preview");
    wireLayerEl.appendChild(preview);
  }

  // ---------- Live Truth Table Generator ----------
  function renderTruthTable() {
    const inputs = state.nodes.filter((n) => n.type === "INPUT");
    const outputs = state.nodes.filter((n) => n.type === "OUTPUT");

    truthTableContainer.innerHTML = "";

    if (inputs.length === 0 || outputs.length === 0) {
      const msg = document.createElement("p");
      msg.className = "empty-note";
      msg.textContent = "Add at least one Input Switch and one Output LED to generate a truth table.";
      truthTableContainer.appendChild(msg);
      return;
    }

    if (inputs.length > 5) {
      const msg = document.createElement("p");
      msg.className = "empty-note";
      msg.textContent = `Truth table supports up to 5 inputs (${Math.pow(2, inputs.length)} rows would be too large).`;
      truthTableContainer.appendChild(msg);
      return;
    }

    // Save the user's current live input states so we can restore them after simulation
    const savedInputValues = inputs.map((n) => n.value);

    const table = document.createElement("table");
    table.className = "truth-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    for (const inp of inputs) {
      const th = document.createElement("th");
      th.textContent = inp.label;
      headerRow.appendChild(th);
    }
    for (const out of outputs) {
      const th = document.createElement("th");
      th.textContent = out.label;
      headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    const totalRows = Math.pow(2, inputs.length);

    for (let r = 0; r < totalRows; r++) {
      const tr = document.createElement("tr");
      let matchesCurrentLive = true;

      for (let c = 0; c < inputs.length; c++) {
        const bit = (r >> (inputs.length - 1 - c)) & 1;
        inputs[c].value = bit;
        if (bit !== savedInputValues[c]) matchesCurrentLive = false;

        const td = document.createElement("td");
        td.textContent = bit;
        if (bit === 1) td.className = "val-1";
        tr.appendChild(td);
      }

      evaluateCircuit();

      for (const out of outputs) {
        const td = document.createElement("td");
        td.textContent = out.value;
        if (out.value === 1) td.className = "val-1";
        tr.appendChild(td);
      }

      if (matchesCurrentLive) {
        tr.classList.add("active-row");
      }

      tbody.appendChild(tr);
    }

    table.appendChild(tbody);
    truthTableContainer.appendChild(table);

    // Restore original live circuit values
    inputs.forEach((inp, idx) => {
      inp.value = savedInputValues[idx];
    });
    evaluateCircuit();
  }

  // ---------- Presets & LocalStorage Persistence ----------
  function clearCircuit() {
    cancelPendingWire();
    state.nodes = [];
    state.wires = [];
    state.nextId = 1;
    state.inputCount = 0;
    state.outputCount = 0;
    refreshAll();
  }

  function loadPreset(name) {
    clearCircuit();

    if (name === "basic-and") {
      const a = addNode("INPUT", 60, 80, "A", 1);
      const b = addNode("INPUT", 60, 210, "B", 0);
      const gate = addNode("AND", 280, 145);
      const out = addNode("OUTPUT", 510, 145, "Y");

      addWire(a.id, gate.id, 0);
      addWire(b.id, gate.id, 1);
      addWire(gate.id, out.id, 0);
      setStatus("Loaded Preset: Basic AND Gate.");
    } else if (name === "half-adder") {
      const a = addNode("INPUT", 50, 80, "A", 1);
      const b = addNode("INPUT", 50, 220, "B", 1);
      const xorGate = addNode("XOR", 270, 75);
      const andGate = addNode("AND", 270, 225);
      const sumOut = addNode("OUTPUT", 500, 75, "SUM");
      const carryOut = addNode("OUTPUT", 500, 225, "CARRY");

      addWire(a.id, xorGate.id, 0);
      addWire(b.id, xorGate.id, 1);
      addWire(a.id, andGate.id, 0);
      addWire(b.id, andGate.id, 1);
      addWire(xorGate.id, sumOut.id, 0);
      addWire(andGate.id, carryOut.id, 0);
      setStatus("Loaded Preset: Half Adder (Sum & Carry).");
    } else if (name === "nand-xor") {
      const a = addNode("INPUT", 40, 80, "A", 1);
      const b = addNode("INPUT", 40, 250, "B", 0);
      const n1 = addNode("NAND", 200, 165);
      const n2 = addNode("NAND", 360, 70);
      const n3 = addNode("NAND", 360, 255);
      const n4 = addNode("NAND", 525, 165);
      const out = addNode("OUTPUT", 685, 165, "XOR");

      addWire(a.id, n1.id, 0);
      addWire(b.id, n1.id, 1);
      addWire(a.id, n2.id, 0);
      addWire(n1.id, n2.id, 1);
      addWire(n1.id, n3.id, 0);
      addWire(b.id, n3.id, 1);
      addWire(n2.id, n4.id, 0);
      addWire(n3.id, n4.id, 1);
      addWire(n4.id, out.id, 0);
      setStatus("Loaded Preset: XOR constructed using 4 NAND Gates.");
    }
  }

  function saveToLocalStorage() {
    const payload = {
      nodes: state.nodes,
      wires: state.wires,
      nextId: state.nextId,
      inputCount: state.inputCount,
      outputCount: state.outputCount
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    setStatus("Circuit saved to browser localStorage.");
  }

  function loadFromLocalStorage() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      setStatus("No saved circuit found in localStorage.");
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      clearCircuit();
      state.nodes = parsed.nodes || [];
      state.wires = parsed.wires || [];
      state.nextId = parsed.nextId || 1;
      state.inputCount = parsed.inputCount || 0;
      state.outputCount = parsed.outputCount || 0;
      refreshAll();
      setStatus("Loaded saved circuit from localStorage.");
    } catch {
      setStatus("Failed to load saved circuit data.");
    }
  }

  // ---------- Utility Helpers ----------
  function findNode(id) {
    return state.nodes.find((n) => n.id === id);
  }

  function getPinCenter(pinEl, wsRect) {
    const r = pinEl.getBoundingClientRect();
    return {
      x: r.left + r.width / 2 - wsRect.left,
      y: r.top + r.height / 2 - wsRect.top
    };
  }

  function buildBezierPath(x1, y1, x2, y2) {
    const dx = Math.max(45, Math.abs(x2 - x1) * 0.5);
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function nextAvailableInputLabel() {
    const existing = new Set(state.nodes.filter((n) => n.type === "INPUT").map((n) => n.label));
    let idx = 0;
    while (existing.has(getAlphaLabel(idx))) {
      idx++;
    }
    return getAlphaLabel(idx);
  }

  function nextAvailableOutputLabel() {
    const existing = new Set(state.nodes.filter((n) => n.type === "OUTPUT").map((n) => n.label));
    let idx = 1;
    while (existing.has(`Y${idx}`)) {
      idx++;
    }
    return `Y${idx}`;
  }

  function getAlphaLabel(index) {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    return letters[index % letters.length] + (index >= 26 ? Math.floor(index / 26) : "");
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function updateStats() {
    statsEl.textContent = `${state.nodes.length} Nodes · ${state.wires.length} Wires`;
  }

  // Start Simulator
  init();
})();
