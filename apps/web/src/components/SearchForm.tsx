import React from 'react';
import { CITY_PRESETS } from '@hotel-rate/shared';

interface SearchFormProps {
  city: string;
  checkIn: string;
  checkOut: string;
  isLoading: boolean;
  isCancelling: boolean;
  validationError: string | null;
  onCityChange: (city: string) => void;
  onCheckInChange: (date: string) => void;
  onCheckOutChange: (date: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

export function SearchForm({
  city,
  checkIn,
  checkOut,
  isLoading,
  isCancelling,
  validationError,
  onCityChange,
  onCheckInChange,
  onCheckOutChange,
  onSubmit,
  onCancel,
}: SearchFormProps) {
  return (
    <form className="search-card" onSubmit={onSubmit} aria-label="Hotel rate search form">
      <div className="search-grid">
        <div className="field field-city">
          <label htmlFor="city-input">Destination City</label>
          <input
            id="city-input"
            type="text"
            placeholder="e.g., Mumbai, Goa, Dubai"
            value={city}
            onChange={(e) => onCityChange(e.target.value)}
            disabled={isLoading}
            autoComplete="off"
            required
          />
        </div>

        <div className="field">
          <label htmlFor="checkin-input">Check-in Date</label>
          <input
            id="checkin-input"
            type="date"
            value={checkIn}
            onChange={(e) => onCheckInChange(e.target.value)}
            disabled={isLoading}
            required
          />
        </div>

        <div className="field">
          <label htmlFor="checkout-input">Check-out Date</label>
          <input
            id="checkout-input"
            type="date"
            value={checkOut}
            min={checkIn || undefined}
            onChange={(e) => onCheckOutChange(e.target.value)}
            disabled={isLoading}
            required
          />
        </div>

        <div className="field field-actions">
          {!isLoading ? (
            <button type="submit" className="btn btn-primary">
              Compare Rates
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-danger"
              onClick={onCancel}
              disabled={isCancelling}
            >
              {isCancelling ? 'Cancelling...' : 'Cancel Search'}
            </button>
          )}
        </div>
      </div>

      {validationError && (
        <p className="field-error" role="alert">
          {validationError}
        </p>
      )}

      <div className="presets-row" aria-label="Quick city presets">
        <span className="presets-label">Popular cities:</span>
        <div className="chip-group">
          {CITY_PRESETS.map((preset) => {
            const active = city.trim().toLowerCase() === preset.city.toLowerCase();
            return (
              <button
                key={preset.city}
                type="button"
                className={`chip ${active ? 'chip-active' : ''}`}
                disabled={isLoading}
                onClick={() => onCityChange(preset.city)}
                aria-pressed={active}
              >
                {preset.label}
                <span className="chip-tag">{preset.region}</span>
              </button>
            );
          })}
        </div>
      </div>
    </form>
  );
}
