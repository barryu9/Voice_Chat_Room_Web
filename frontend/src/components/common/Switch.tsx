import React from 'react';

interface SwitchProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
}

export const Switch: React.FC<SwitchProps> = ({ label, checked, onChange, disabled, title }) => (
  <button type="button" role="switch" aria-label={label} aria-checked={checked}
    disabled={disabled} title={title} onClick={() => onChange(!checked)}
    className={`relative shrink-0 w-10 h-6 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${checked ? 'bg-primary-500' : 'bg-gray-600'}`}>
    <div className={`absolute top-0.5 left-0 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
  </button>
);
