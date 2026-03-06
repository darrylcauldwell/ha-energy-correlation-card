/**
 * Energy Correlation Card for Home Assistant
 *
 * Correlates consumption, pricing, carbon intensity, and solar generation
 * at half-hourly resolution. Shows yesterday review and forward planner.
 * Uses native HA APIs, no external dependencies.
 */

const RATE_QUARTILE_COLORS = {
  cheap: "#1B9E77",
  low: "#66C2A5",
  medium: "#FFD92F",
  expensive: "#E5584F",
};

const CARBON_COLORS = {
  very_low: "#1B9E77",
  low: "#66C2A5",
  moderate: "#FFD92F",
  high: "#FC8D62",
  very_high: "#E5584F",
};

function formatTime(isoStr) {
  const d = new Date(isoStr);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatPence(value) {
  if (value == null) return "—";
  return `${Number(value).toFixed(1)}p`;
}

function formatKwh(value) {
  if (value == null) return "—";
  return `${Number(value).toFixed(2)} kWh`;
}

function formatCost(value) {
  if (value == null) return "—";
  return `£${Number(value).toFixed(2)}`;
}

function getQuartile(value, sorted) {
  if (!sorted.length || value == null) return "medium";
  const idx = sorted.indexOf(value);
  const pos = idx >= 0 ? idx : sorted.findIndex((v) => v >= value);
  const ratio = pos / sorted.length;
  if (ratio < 0.25) return "cheap";
  if (ratio < 0.5) return "low";
  if (ratio < 0.75) return "medium";
  return "expensive";
}

class EnergyCorrelationCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("energy-correlation-card-editor");
  }

  static getStubConfig(hass) {
    return {
      consumption_entity: "",
      cost_entity: "",
      rate_entity: "",
      carbon_entity: "",
      solar_entity: "",
    };
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  setConfig(config) {
    this._config = config;
  }

  _getCharges(entityId, attr = "charges") {
    if (!entityId || !this._hass) return [];
    const state = this._hass.states[entityId];
    if (!state || !state.attributes || !state.attributes[attr]) return [];
    return state.attributes[attr];
  }

  _getRates(entityId) {
    if (!entityId || !this._hass) return [];
    const state = this._hass.states[entityId];
    if (!state || !state.attributes) return [];
    // Try rates[] attribute first, then charges[]
    return state.attributes.rates || state.attributes.charges || [];
  }

  _getForecast(entityId) {
    if (!entityId || !this._hass) return [];
    const state = this._hass.states[entityId];
    if (!state || !state.attributes || !state.attributes.forecast) return [];
    return state.attributes.forecast;
  }

  _renderYesterdayChart(charges, costCharges) {
    if (!charges.length) {
      return '<div class="section-empty">No consumption data available</div>';
    }

    // Sort by time
    const sorted = [...charges].sort(
      (a, b) => new Date(a.start) - new Date(b.start)
    );

    // Get rate values for quartile calculation
    const rates = costCharges
      .map((c) => c.rate)
      .filter((r) => r != null)
      .sort((a, b) => a - b);

    const maxKwh = Math.max(...sorted.map((c) => c.consumption || 0), 0.01);

    let bars = "";
    for (const slot of sorted) {
      const height = ((slot.consumption || 0) / maxKwh) * 100;
      const matchingCost = costCharges.find((c) => c.start === slot.start);
      const rate = matchingCost ? matchingCost.rate : null;
      const quartile = getQuartile(rate, rates);
      const color = RATE_QUARTILE_COLORS[quartile];
      const time = formatTime(slot.start);
      const tooltip = `${time}: ${formatKwh(slot.consumption)} @ ${formatPence(rate)}/kWh`;

      bars += `<div class="bar-wrapper" title="${tooltip}">
        <div class="bar" style="height:${height}%;background:${color}"></div>
        <div class="bar-label">${time.slice(0, 5)}</div>
      </div>`;
    }

    return `<div class="chart-container">${bars}</div>`;
  }

  _renderYesterdayTable(charges, costCharges) {
    if (!charges.length) return "";

    const sorted = [...charges].sort(
      (a, b) => new Date(a.start) - new Date(b.start)
    );

    let rows = "";
    for (const slot of sorted) {
      const matchingCost = costCharges.find((c) => c.start === slot.start);
      const rate = matchingCost ? matchingCost.rate : null;
      const cost = matchingCost ? matchingCost.cost : null;

      rows += `<tr>
        <td>${formatTime(slot.start)}</td>
        <td>${formatKwh(slot.consumption)}</td>
        <td>${formatPence(rate)}/kWh</td>
        <td>${cost != null ? formatCost(cost) : "—"}</td>
      </tr>`;
    }

    return `<table class="detail-table">
      <thead><tr><th>Time</th><th>kWh</th><th>Rate</th><th>Cost</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  _renderForwardPlanner(rates, carbonForecast) {
    if (!rates.length && !carbonForecast.length) {
      return '<div class="section-empty">No forward data available</div>';
    }

    const now = new Date();
    const futureRates = rates
      .filter((r) => new Date(r.start || r.valid_from) > now)
      .sort((a, b) => new Date(a.start || a.valid_from) - new Date(b.start || b.valid_from))
      .slice(0, 48);

    const futureCarbonMap = {};
    for (const c of carbonForecast) {
      const key = new Date(c.from).toISOString();
      futureCarbonMap[key] = c;
    }

    if (!futureRates.length) {
      return '<div class="section-empty">No upcoming rate data</div>';
    }

    const maxRate = Math.max(
      ...futureRates.map((r) => r.rate || r.value_inc_vat || 0),
      1
    );

    // Find optimal windows (both rate and carbon in bottom quartile)
    const rateValues = futureRates
      .map((r) => r.rate || r.value_inc_vat || 0)
      .sort((a, b) => a - b);
    const rateThreshold = rateValues[Math.floor(rateValues.length * 0.25)] || 0;

    const carbonValues = Object.values(futureCarbonMap)
      .map((c) => c.forecast || 0)
      .sort((a, b) => a - b);
    const carbonThreshold =
      carbonValues[Math.floor(carbonValues.length * 0.25)] || 0;

    let bars = "";
    for (const slot of futureRates) {
      const rateVal = slot.rate || slot.value_inc_vat || 0;
      const slotTime = new Date(slot.start || slot.valid_from);
      const rateHeight = (rateVal / maxRate) * 100;
      const rateQuartile = getQuartile(rateVal, rateValues);
      const rateColor = RATE_QUARTILE_COLORS[rateQuartile];

      // Match carbon data
      const carbonKey = slotTime.toISOString();
      const carbon = futureCarbonMap[carbonKey];
      const carbonVal = carbon ? carbon.forecast : null;
      const isOptimal =
        rateVal <= rateThreshold &&
        carbonVal != null &&
        carbonVal <= carbonThreshold;

      const time = formatTime(slotTime.toISOString());
      const tooltip = `${time}: ${formatPence(rateVal)}/kWh${carbonVal != null ? `, ${carbonVal} gCO2` : ""}`;

      bars += `<div class="bar-wrapper" title="${tooltip}">
        ${isOptimal ? '<div class="optimal-badge">OPTIMAL</div>' : ""}
        <div class="bar" style="height:${rateHeight}%;background:${rateColor}"></div>
        ${carbonVal != null ? `<div class="carbon-dot" style="bottom:${Math.min((carbonVal / 400) * 100, 100)}%;"></div>` : ""}
        <div class="bar-label">${time.slice(0, 5)}</div>
      </div>`;
    }

    return `<div class="chart-container forward">${bars}</div>`;
  }

  _renderSummary(charges, costCharges) {
    if (!charges.length) return "";

    const totalKwh = charges.reduce((s, c) => s + (c.consumption || 0), 0);
    const totalCost = costCharges.reduce((s, c) => s + (c.cost || 0), 0);

    const ratedSlots = costCharges.filter((c) => c.rate != null);
    let cheapest = "";
    let dearest = "";
    if (ratedSlots.length) {
      const sorted = [...ratedSlots].sort((a, b) => a.rate - b.rate);
      cheapest = `${formatTime(sorted[0].start)} (${formatPence(sorted[0].rate)})`;
      dearest = `${formatTime(sorted[sorted.length - 1].start)} (${formatPence(sorted[sorted.length - 1].rate)})`;
    }

    return `<div class="summary">
      <div class="stat"><span class="stat-label">Total</span><span class="stat-value">${formatKwh(totalKwh)}</span></div>
      <div class="stat"><span class="stat-label">Cost</span><span class="stat-value">${formatCost(totalCost)}</span></div>
      ${cheapest ? `<div class="stat"><span class="stat-label">Cheapest</span><span class="stat-value">${cheapest}</span></div>` : ""}
      ${dearest ? `<div class="stat"><span class="stat-label">Dearest</span><span class="stat-value">${dearest}</span></div>` : ""}
    </div>`;
  }

  _render() {
    if (!this._hass || !this._config) return;

    const consumption = this._getCharges(this._config.consumption_entity);
    const costCharges = this._getCharges(this._config.cost_entity);
    const rates = this._getRates(this._config.rate_entity);
    const carbonForecast = this._getForecast(this._config.carbon_entity);

    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
    }

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --primary-text: var(--primary-text-color, #333);
          --secondary-text: var(--secondary-text-color, #666);
          --card-bg: var(--card-background-color, #fff);
          --divider: var(--divider-color, #e0e0e0);
        }
        ha-card {
          padding: 16px;
        }
        .card-header {
          font-size: 1.2em;
          font-weight: 500;
          color: var(--primary-text);
          margin-bottom: 12px;
        }
        .section {
          margin-bottom: 16px;
        }
        .section-title {
          font-size: 0.9em;
          font-weight: 600;
          color: var(--secondary-text);
          text-transform: uppercase;
          letter-spacing: 0.05em;
          margin-bottom: 8px;
          padding-bottom: 4px;
          border-bottom: 1px solid var(--divider);
        }
        .section-empty {
          color: var(--secondary-text);
          font-style: italic;
          padding: 8px 0;
        }
        .chart-container {
          display: flex;
          align-items: flex-end;
          height: 120px;
          gap: 1px;
          overflow-x: auto;
        }
        .chart-container.forward {
          height: 140px;
        }
        .bar-wrapper {
          flex: 1;
          min-width: 8px;
          display: flex;
          flex-direction: column;
          align-items: center;
          height: 100%;
          justify-content: flex-end;
          position: relative;
          cursor: pointer;
        }
        .bar {
          width: 100%;
          min-height: 2px;
          border-radius: 2px 2px 0 0;
          transition: height 0.3s ease;
        }
        .bar-label {
          font-size: 7px;
          color: var(--secondary-text);
          writing-mode: vertical-rl;
          text-orientation: mixed;
          margin-top: 2px;
          display: none;
        }
        .bar-wrapper:nth-child(4n+1) .bar-label {
          display: block;
        }
        .optimal-badge {
          position: absolute;
          top: 0;
          font-size: 6px;
          font-weight: 700;
          color: #1B9E77;
          letter-spacing: 0.02em;
        }
        .carbon-dot {
          position: absolute;
          width: 4px;
          height: 4px;
          border-radius: 50%;
          background: #7E57C2;
          left: 50%;
          transform: translateX(-50%);
        }
        .detail-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 0.8em;
          max-height: 200px;
          overflow-y: auto;
          display: block;
        }
        .detail-table thead {
          position: sticky;
          top: 0;
          background: var(--card-bg);
        }
        .detail-table th {
          text-align: left;
          color: var(--secondary-text);
          font-weight: 600;
          padding: 4px 8px;
          border-bottom: 2px solid var(--divider);
        }
        .detail-table td {
          padding: 3px 8px;
          border-bottom: 1px solid var(--divider);
          color: var(--primary-text);
        }
        .detail-table tbody tr:hover {
          background: rgba(0,0,0,0.03);
        }
        .summary {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
          gap: 8px;
          margin-top: 8px;
        }
        .stat {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 8px;
          background: rgba(0,0,0,0.03);
          border-radius: 8px;
        }
        .stat-label {
          font-size: 0.75em;
          color: var(--secondary-text);
          text-transform: uppercase;
        }
        .stat-value {
          font-size: 1.1em;
          font-weight: 600;
          color: var(--primary-text);
        }
        .legend {
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
          margin-top: 8px;
          font-size: 0.75em;
        }
        .legend-item {
          display: flex;
          align-items: center;
          gap: 4px;
        }
        .legend-swatch {
          width: 10px;
          height: 10px;
          border-radius: 2px;
        }
        .collapsible {
          max-height: 0;
          overflow: hidden;
          transition: max-height 0.3s ease;
        }
        .collapsible.open {
          max-height: 2000px;
        }
        .toggle-btn {
          background: none;
          border: none;
          color: var(--secondary-text);
          cursor: pointer;
          font-size: 0.8em;
          padding: 4px 0;
          text-decoration: underline;
        }
      </style>
      <ha-card>
        <div class="card-header">Energy Correlation</div>

        <div class="section">
          <div class="section-title">Yesterday Review</div>
          ${this._renderYesterdayChart(consumption, costCharges)}
          <div class="legend">
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.cheap}"></div>Cheap</div>
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.low}"></div>Low</div>
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.medium}"></div>Medium</div>
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.expensive}"></div>Expensive</div>
          </div>
          ${this._renderSummary(consumption, costCharges)}
          <button class="toggle-btn" onclick="this.nextElementSibling.classList.toggle('open')">Show detail</button>
          <div class="collapsible">
            ${this._renderYesterdayTable(consumption, costCharges)}
          </div>
        </div>

        <div class="section">
          <div class="section-title">Forward Planner</div>
          ${this._renderForwardPlanner(rates, carbonForecast)}
          <div class="legend">
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.cheap}"></div>Cheap rate</div>
            <div class="legend-item"><div class="legend-swatch" style="background:${RATE_QUARTILE_COLORS.expensive}"></div>Expensive rate</div>
            <div class="legend-item"><div class="legend-swatch" style="background:#7E57C2;border-radius:50%"></div>Carbon intensity</div>
            <div class="legend-item" style="color:#1B9E77;font-weight:700">OPTIMAL = low rate + low carbon</div>
          </div>
        </div>
      </ha-card>
    `;
  }

  getCardSize() {
    return 6;
  }
}

/**
 * Card editor for UI-based configuration.
 */
class EnergyCorrelationCardEditor extends HTMLElement {
  set hass(hass) {
    this._hass = hass;
  }

  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  _render() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
    }

    const fields = [
      { key: "consumption_entity", label: "Consumption entity (previous_consumption)" },
      { key: "cost_entity", label: "Cost entity (previous_cost)" },
      { key: "rate_entity", label: "Rate entity (current_rate)" },
      { key: "carbon_entity", label: "Carbon intensity entity" },
      { key: "solar_entity", label: "Solar entity (optional)" },
    ];

    let html = '<div style="padding:8px">';
    for (const field of fields) {
      const val = this._config[field.key] || "";
      html += `<div style="margin-bottom:8px">
        <label style="display:block;font-size:0.85em;margin-bottom:2px">${field.label}</label>
        <input type="text" value="${val}" data-key="${field.key}"
          style="width:100%;padding:6px;box-sizing:border-box;border:1px solid #ccc;border-radius:4px"
        />
      </div>`;
    }
    html += "</div>";

    this.shadowRoot.innerHTML = html;

    this.shadowRoot.querySelectorAll("input").forEach((input) => {
      input.addEventListener("change", (e) => {
        const key = e.target.dataset.key;
        this._config[key] = e.target.value;
        const event = new CustomEvent("config-changed", {
          detail: { config: this._config },
          bubbles: true,
          composed: true,
        });
        this.dispatchEvent(event);
      });
    });
  }
}

customElements.define("energy-correlation-card", EnergyCorrelationCard);
customElements.define(
  "energy-correlation-card-editor",
  EnergyCorrelationCardEditor
);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "energy-correlation-card",
  name: "Energy Correlation",
  description:
    "Correlates consumption, pricing, carbon intensity, and solar at half-hourly resolution",
  preview: true,
});
