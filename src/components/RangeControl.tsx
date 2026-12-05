"use client";

import { useId, type CSSProperties } from "react";

interface RangeControlProps {
  label: string;
  name: string;
  min: number;
  max: number;
  step: number;
  value: number;
  displayValue: string;
  hint: string;
  onChange: (value: number) => void;
}

export function RangeControl({
  label,
  name,
  min,
  max,
  step,
  value,
  displayValue,
  hint,
  onChange,
}: RangeControlProps) {
  const inputId = useId();
  const hintId = useId();

  const sliderVars = {
    "--attr-min": min,
    "--attr-max": max,
    "--control-value": value,
  } as CSSProperties;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-medium">
          {label}
        </label>
        <span className="font-mono text-sm font-semibold text-(--brand)">
          {displayValue}
        </span>
      </div>
      <input
        id={inputId}
        name={name}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={displayValue}
        aria-describedby={hintId}
        style={sliderVars}
        className="cf-slider"
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <p id={hintId} className="text-xs text-(--muted)">
        {hint}
      </p>
    </div>
  );
}
