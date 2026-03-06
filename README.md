# Energy Correlation Card

Custom Lovelace card for Home Assistant that correlates energy consumption, pricing, carbon intensity, and solar generation at half-hourly resolution.

## Features

- **Yesterday Review** — bar chart of consumption colored by rate quartile + collapsible detail table (Time | kWh | Rate | Cost)
- **Forward Planner** — bar chart of upcoming rates with carbon intensity dots, OPTIMAL badges where both rate and carbon are low
- **Summary stats** — total kWh, total cost, cheapest/dearest windows

## Installation

### Manual

1. Copy `energy-correlation-card.js` to `config/www/`
2. Add resource in Lovelace:
   - URL: `/local/energy-correlation-card.js`
   - Type: JavaScript Module

### HACS

1. Add this repository as a custom repository (Lovelace category)
2. Install "Energy Correlation Card"
3. Add the resource via HACS

## Configuration

Add the card via the UI editor or YAML:

```yaml
type: custom:energy-correlation-card
consumption_entity: sensor.octopus_energy_1100009640372_22l4344979_previous_consumption
cost_entity: sensor.octopus_energy_1100009640372_22l4344979_previous_cost
rate_entity: sensor.octopus_energy_1100009640372_22l4344979_current_rate
carbon_entity: sensor.uk_carbon_intensity_regional_carbon_intensity
solar_entity: sensor.solax_pv_power_total  # optional
```

### Entity Requirements

| Config key | Expected attributes | Source |
|------------|-------------------|--------|
| `consumption_entity` | `charges[]` with `start`, `end`, `consumption` | Octopus Energy `_previous_consumption` sensor |
| `cost_entity` | `charges[]` with `start`, `end`, `rate`, `cost` | Octopus Energy `_previous_cost` sensor |
| `rate_entity` | `charges[]` or `rates[]` with `start`/`valid_from`, `rate`/`value_inc_vat` | Octopus Energy `_current_rate` sensor |
| `carbon_entity` | `forecast[]` with `from`, `forecast` | UK Carbon Intensity sensor |
| `solar_entity` | (optional) Used for solar overlay in future version | SolaX sensor |

## Rate Quartile Colors

- Green: Cheapest 25% of rates
- Light green: 25-50%
- Yellow: 50-75%
- Red: Most expensive 25%

## License

MIT
