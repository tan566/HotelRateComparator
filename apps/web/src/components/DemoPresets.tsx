import { DEMO_PRESETS, SimulationMode } from '@hotel-rate/shared';

interface DemoPresetsProps {
  selectedMode: SimulationMode;
  disabled: boolean;
  onSelect: (mode: SimulationMode) => void;
}

export function DemoPresets({ selectedMode, disabled, onSelect }: DemoPresetsProps) {
  const basic = DEMO_PRESETS.filter((p) => p.category === 'Basic');
  const advanced = DEMO_PRESETS.filter((p) => p.category === 'Advanced');
  const activePreset = DEMO_PRESETS.find((p) => p.id === selectedMode);

  return (
    <section className="panel" aria-label="Temporal simulation scenarios">
      <div className="panel-header">
        <div>
          <h2>Simulation Scenarios</h2>
          <p className="panel-subtitle">
            Test mock Supplier A &amp; B behavior inside the Temporal workflow.
          </p>
        </div>
      </div>

      <div className="preset-group">
        <span className="group-label">Basic Scenarios</span>
        <div className="preset-grid">
          {basic.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              className={`preset-btn ${selectedMode === preset.id ? 'preset-btn-active' : ''}`}
              onClick={() => onSelect(preset.id)}
              aria-pressed={selectedMode === preset.id}
              title={preset.description}
            >
              <span className="preset-btn-title">{preset.shortLabel}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="preset-group">
        <span className="group-label">Advanced Scenarios</span>
        <div className="preset-grid">
          {advanced.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              className={`preset-btn preset-btn-adv ${selectedMode === preset.id ? 'preset-btn-active' : ''}`}
              onClick={() => onSelect(preset.id)}
              aria-pressed={selectedMode === preset.id}
              title={preset.description}
            >
              <span className="preset-btn-title">{preset.shortLabel}</span>
            </button>
          ))}
        </div>
      </div>

      {activePreset && (
        <div className="preset-info" aria-live="polite">
          <div className="preset-info-title">
            <span className={`badge ${activePreset.category === 'Advanced' ? 'badge-purple' : 'badge-blue'}`}>
              {activePreset.category}
            </span>
            <strong>{activePreset.label}</strong>
          </div>
          <p>{activePreset.description}</p>
          <p className="expected-text">
            <span>Expected:</span> {activePreset.expectedOutcome}
          </p>
        </div>
      )}
    </section>
  );
}
